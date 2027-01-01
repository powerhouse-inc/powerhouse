import { makeExecutableSchema } from "@graphql-tools/schema";
import type * as Reactor from "@powerhousedao/reactor";
import { JobStatus } from "@powerhousedao/reactor";
import type {
  IndexReadAccess,
  IModelIndexClient,
  IReactorReadClient,
} from "@powerhousedao/reactor";
import { IndexQueryError, indexId, sealIndexPlan } from "document-model";
import { describe, expect, it, vi } from "vitest";
import { schemaFor } from "../src/graphql/indexes/discovery.js";
import { CursorDelivery } from "../src/graphql/indexes/cursor-delivery.js";
import { setAuthContext } from "../src/graphql/gateway/auth-middleware.js";
import { createGraphQLSSEHandler } from "../src/graphql/sse.js";
import {
  bindIndexContext,
  IndexHost,
  setInternalIndexRoute,
  typedIndexClient,
  withoutStandaloneIndexes,
} from "../src/graphql/indexes/request.js";
import type { Context } from "../src/graphql/types.js";
import type { AuthService } from "../src/services/auth.service.js";
import {
  AuthorizationPolicy,
  createAuthorizationService,
} from "../src/services/authorization.service.js";
import type { DocumentPermissionService } from "../src/services/document-permission.service.js";
import { DocumentPermissionSnapshot } from "../src/services/permission-cache.js";

const reactor = vi.hoisted(() => ({
  installed: vi.fn<typeof Reactor.getInstalledIndexes>(),
  capture: vi.fn<typeof Reactor.captureIndexCatalogRevision>(),
  job: vi.fn<typeof Reactor.readIndexCallerJob>(),
  combine: vi.fn<typeof Reactor.combineReadIndexBarriers>(),
  ancestors: vi.fn<() => Promise<string[]>>(),
  bind: vi.fn<
    (read: IReactorReadClient, access: IndexReadAccess) => IModelIndexClient
  >(),
}));
vi.mock("@powerhousedao/reactor", async (importOriginal) => ({
  ...(await importOriginal<typeof Reactor>()),
  getInstalledIndexes: reactor.installed,
  captureIndexCatalogRevision: reactor.capture,
  readIndexCallerJob: reactor.job,
  combineReadIndexBarriers: reactor.combine,
  bindModelIndexes: reactor.bind,
  withdrawReaderIndexCursors: vi.fn(),
}));

describe("index schema views", () => {
  it("reuses only the same visible fields on the same published schema", () => {
    const build = () =>
      makeExecutableSchema({
        typeDefs:
          "type Query { books: [String!] loans: [String!] ordinary: Int _service: String }",
      });
    const schema = build();
    const hidden = new Set(["Query.loans", "Query.ordinary"]);
    const first = schemaFor(schema, hidden);
    expect(Object.keys(first.getQueryType()?.getFields() ?? {})).toEqual([
      "books",
    ]);
    expect(schemaFor(schema, new Set([...hidden].reverse()))).toBe(first);

    hidden.delete("Query.loans");
    hidden.add("Query.books");
    expect(
      Object.keys(schemaFor(schema, hidden).getQueryType()?.getFields() ?? {}),
    ).toEqual(["loans"]);
    expect(Object.keys(first.getQueryType()?.getFields() ?? {})).toEqual([
      "books",
    ]);
    expect(schemaFor(build(), hidden)).not.toBe(schemaFor(schema, hidden));
    expect(
      Object.keys(
        schemaFor(schema, new Set()).getQueryType()?.getFields() ?? {},
      ),
    ).toEqual(["books", "loans", "ordinary"]);
  });
});

const todo = sealIndexPlan({
  formatVersion: 1,
  source: "model",
  documentType: "test/todo",
  version: 2,
  scope: "global",
  name: "byTitle",
  mode: "document",
  kind: "ordered",
  key: [
    {
      type: "String",
      codec: "text-v1",
      nullable: false,
      direction: "asc",
      nulls: "skip",
    },
  ],
  include: {},
  dependencies: [
    {
      alias: "todo",
      documentType: "test/todo",
      version: 2,
      paths: [["state", "global", "title"]],
    },
  ],
});
const read = {
  resolveIdOrSlug: (id: string) => Promise.resolve(id),
} as IReactorReadClient;
const user = {
  address: "admin",
  chainId: 1,
  networkId: "eip155",
  appKey: "key",
};
const session = {
  ...user,
  via: "host-session",
  hostSession: { id: "session", scope: "documents:write", grant: "device" },
} as const;
const routes = [{ kind: "typed", plans: [indexId(todo)] }] as const;
const authorization = createAuthorizationService({
  policy: AuthorizationPolicy.OPEN,
  admins: [],
  defaultProtection: false,
});
const id = indexId(todo);
reactor.installed.mockReturnValue([todo]);

function req(caller?: typeof user) {
  const request = new Request("http://localhost/graphql/r");
  if (caller)
    setAuthContext(request, { user: caller, admins: [], auth_enabled: true });
  return request;
}

function bind(host: IndexHost, request: Request) {
  const scope = host.start(request, []);
  scope.typed();
  const [client, access] = reactor.bind.mock.calls.at(-1)!;
  expect(client).toBe(read);
  return access;
}

describe("request-bound index reads", () => {
  it("shares the original elapsed budget across subgraphs even before timers run", async () => {
    const host = new IndexHost({ read, authorization }, { routes });
    const now = vi.spyOn(performance, "now").mockReturnValue(100);
    try {
      const outer = host.start(req(user), []);
      const deadline = outer.signalFor(1000);
      const inner = host.start(req(user), [], deadline, outer);
      const check = vi.fn(() => {
        now.mockReturnValue(1100);
        return Promise.resolve();
      });
      inner.beforeRelease(check);
      expect(deadline.aborted).toBe(false);
      await expect(inner.release()).rejects.toMatchObject({
        code: "INDEX_TIMEOUT",
      });
      expect(check).toHaveBeenCalledTimes(1);
      const late = host.start(req(user), [], undefined, inner);
      late.beforeRelease(check);
      await expect(late.release()).rejects.toMatchObject({
        code: "INDEX_TIMEOUT",
      });
      expect(check).toHaveBeenCalledTimes(1);
    } finally {
      now.mockRestore();
    }
  });

  it.each(["host", "field"])(
    "keeps a child's %s deadline through the last sibling's release check",
    async (kind) => {
      const host = new IndexHost({ read, authorization }, { routes });
      const now = vi.spyOn(performance, "now").mockReturnValue(100);
      try {
        const outer = host.start(req(user), []);
        const inner = host.start(
          req(user),
          [],
          kind === "host" ? outer.signalFor(1000) : undefined,
          outer,
        );
        inner.beforeRelease(
          () => Promise.resolve(),
          kind === "field" ? inner.signalFor(1000) : undefined,
        );
        outer.beforeRelease(inner.release);
        outer.beforeRelease(() => {
          now.mockReturnValue(1100);
          return Promise.resolve();
        });
        await expect(outer.release()).rejects.toMatchObject({
          code: "INDEX_TIMEOUT",
        });
      } finally {
        now.mockRestore();
      }
    },
  );

  it.each([true, false])(
    "rechecks earlier fields when the catalog moves before release (still admitted: %s)",
    async (admitted) => {
      const bound: IModelIndexClient = {
        queryIndex: vi.fn(),
        inspectIndexes: vi.fn(),
        explainIndex: vi.fn(),
        subscribeIndex: vi.fn(),
      };
      reactor.bind.mockReturnValueOnce(bound);
      let catalog = 1;
      reactor.capture.mockImplementation(() => {
        const captured = catalog;
        return () => catalog === captured;
      });
      const scope = new IndexHost({ read, authorization }, { routes }).start(
        req(user),
        [],
      );
      scope.typed();
      const seen: number[] = [];
      scope.beforeRelease(() => {
        seen.push(catalog);
        if (catalog === 2 && !admitted)
          return Promise.reject(new IndexQueryError("INDEX_DENIED"));
        return Promise.resolve();
      });
      scope.beforeRelease(() => {
        catalog = 2;
        return Promise.resolve();
      });
      if (admitted) await expect(scope.release()).resolves.toBeUndefined();
      else
        await expect(scope.release()).rejects.toMatchObject({
          code: "INDEX_DENIED",
        });
      expect(seen).toEqual([1, 2]);
    },
  );

  it("checks the first subgraph's host revision after the last subgraph finishes", async () => {
    const host = new IndexHost({ read, authorization }, { routes });
    const outer = host.start(req(user), []);
    const first = host.start(req(user), [], undefined, outer);
    const last = host.start(req(user), [], undefined, outer);
    let revision = 0;
    reactor.bind.mockReturnValueOnce({
      queryIndex: vi.fn(),
      inspectIndexes: vi.fn(),
      explainIndex: vi.fn(),
      subscribeIndex: vi.fn(),
    });
    reactor.capture.mockImplementation(() => {
      const before = revision;
      return () => before === revision;
    });
    first.typed();
    first.beforeRelease(() =>
      revision === 0
        ? Promise.resolve()
        : Promise.reject(new IndexQueryError("INDEX_DENIED")),
    );
    last.beforeRelease(() => {
      revision = 1;
      return Promise.resolve();
    });
    outer.beforeRelease(first.release);
    outer.beforeRelease(last.release);
    await expect(outer.release()).rejects.toMatchObject({
      code: "INDEX_DENIED",
    });
  });

  it.each(["one schema", "subgraphs"] as const)(
    "retains earlier storage decisions through later fields on %s",
    async (layout) => {
      const host = new IndexHost({ read, authorization }, { routes });
      const outer = host.start(req(user), []);
      const part = () => {
        if (layout === "one schema") return outer;
        const scope = host.start(req(user), [], undefined, outer);
        outer.beforeRelease(scope.release);
        return scope;
      };
      let present = true;
      let earlier = 0;
      const first = part();
      const last = part();
      first.typed();
      const access = reactor.bind.mock.calls.at(-1)![1];
      first.beforeRelease(() => {
        earlier++;
        if (!present)
          return Promise.reject(new IndexQueryError("INDEX_DENIED"));
        access.observeRelease!(() => Promise.resolve(present));
        return Promise.resolve();
      });
      last.beforeRelease(() => {
        present = false;
        return Promise.resolve();
      });
      await expect(outer.release()).rejects.toMatchObject({
        code: "INDEX_DENIED",
      });
      expect(earlier).toBe(2);
    },
  );

  it.each(["host", "permissions"] as const)(
    "withholds earlier fields when a later field changes %s authorization",
    async (source) => {
      let version = 0;
      const permissions = {
        get revision() {
          return source === "permissions" ? String(version) : "0";
        },
      } as DocumentPermissionService;
      const host = new IndexHost(
        { read, authorization, permissions },
        {
          routes,
          authorizationRevision: (caller) => {
            expect(caller?.address).toBe(user.address);
            return source === "host" ? version : 0;
          },
        },
      );
      const access = bind(host, req(user));
      const before = access.authorizationRevision?.();
      const scope = host.start(req(user), []);
      scope.beforeRelease(async () => {
        expect(await access.admit(todo, id)).toBe(true);
      });
      scope.beforeRelease(() => {
        version++;
        return Promise.resolve();
      });
      await expect(scope.release()).rejects.toMatchObject({
        code: "INDEX_UNAVAILABLE",
      });
      expect(access.authorizationRevision?.()).not.toBe(before);
    },
  );

  it.each(["", "  ", -1, NaN, 1.5, Number.MAX_SAFE_INTEGER + 1])(
    "rejects invalid authorization revision %s",
    async (revision) => {
      const host = new IndexHost(
        { read, authorization },
        { routes, authorizationRevision: () => revision },
      );
      const scope = host.start(req(user), []);
      scope.beforeRelease(() => Promise.resolve());
      await expect(scope.release()).rejects.toMatchObject({
        code: "INDEX_UNAVAILABLE",
      });
    },
  );

  it.each(["confirmation", "credential", "synchronous guard"])(
    "withholds an earlier field after a late change during %s",
    async (during) => {
      let allowed = true;
      let checks = 0;
      const auth = {
        isCredentialValid: () => {
          if (during === "credential" && ++checks === 2) allowed = false;
          return Promise.resolve(true);
        },
      } as unknown as AuthService;
      const host = new IndexHost({ read, authorization, auth }, { routes });
      const scope = host.start(req(user), []);
      scope.typed();
      const access = reactor.bind.mock.calls.at(-1)![1];
      scope.beforeRelease(() => {
        if (!allowed) throw new IndexQueryError("INDEX_DENIED");
        if (during === "synchronous guard")
          access.observeRelease!(
            () => Promise.resolve(true),
            () => allowed,
          );
        else access.observeRelease!(() => Promise.resolve(allowed));
        return Promise.resolve();
      });
      scope.beforeRelease(() => {
        access.observeRelease!(
          () => {
            if (during !== "credential") allowed = false;
            return Promise.resolve(true);
          },
          during === "synchronous guard" ? () => true : undefined,
        );
        return Promise.resolve();
      });
      await expect(scope.release()).rejects.toMatchObject({
        code: "INDEX_DENIED",
      });
    },
  );

  it("withholds an unchanged page if the principal expires during its release check", async () => {
    let current = true;
    const auth = {
      isCredentialValid: () => Promise.resolve(current),
    } as unknown as AuthService;
    const scope = new IndexHost({ read, authorization, auth }).start(
      req(user),
      [],
    );
    scope.beforeRelease(() => {
      current = false;
      return Promise.resolve();
    });
    await expect(scope.release()).rejects.toMatchObject({
      code: "INDEX_DENIED",
    });
  });

  it("reads job proofs as the caller even when typed queries are disabled", async () => {
    const receipt: Reactor.JobInfo = {
      id: "job",
      documentId: "doc",
      status: JobStatus.READ_READY,
      createdAtUtcIso: "",
      meta: { batchId: "job", batchJobIds: ["job"] },
      consistencyToken: {
        version: 1,
        createdAtUtcIso: "",
        coordinates: [],
        indexBarrier: "bound",
      },
    };
    const bound: IModelIndexClient = {
      queryIndex: vi.fn(),
      inspectIndexes: vi.fn(),
      explainIndex: vi.fn(),
      subscribeIndex: vi.fn(),
    };
    const getJobStatus = vi.fn().mockResolvedValue(receipt);
    const legacy = { ...read, getJobStatus };
    const current = { ...legacy, ...bound };
    reactor.bind.mockReturnValueOnce(bound);
    reactor.job.mockResolvedValueOnce(receipt);
    const scope = new IndexHost({ read: current, authorization }).start(
      req(user),
      [],
    );
    expect(scope.typed).toThrow();
    expect(await scope.readJob("job")).toEqual(receipt);
    expect(reactor.job).toHaveBeenCalledWith(bound, "job", scope.signal);
    expect(reactor.bind).toHaveBeenCalledWith(
      current,
      expect.objectContaining({
        subject: { address: user.address, key: user.appKey },
      }),
    );
    expect(getJobStatus).not.toHaveBeenCalled();
    const older = new IndexHost({ read: legacy, authorization }).start(
      req(user),
      [],
    );
    const result = await older.readJob("job");
    expect(getJobStatus).toHaveBeenCalledWith("job", older.signal);
    expect(result.id).toBe(receipt.id);
    expect(result.consistencyToken).not.toHaveProperty("indexBarrier");
  });

  it("checks every completed SSE payload before delivery and prevents shared caching", async () => {
    const auth = {
      isCredentialValid: vi
        .fn()
        .mockResolvedValueOnce(true)
        .mockResolvedValue(false),
    } as unknown as AuthService;
    const host = new IndexHost({ read, authorization, auth }, { routes });
    const schema = makeExecutableSchema({
      typeDefs:
        "type Query { ping:String } type Subscription { subscribeIndex: String! }",
      resolvers: {
        Subscription: {
          subscribeIndex: {
            async *subscribe() {
              yield { subscribeIndex: "visible" };
              await new Promise<void>((resolve) => setImmediate(resolve));
              yield { subscribeIndex: "withheld" };
            },
          },
        },
      },
    });
    const handler = createGraphQLSSEHandler({
      schema,
      contextFactory: (request) => {
        setAuthContext(request, { user, admins: [], auth_enabled: true });
        host.start(request, []);
        return bindIndexContext({ user } as Context, request);
      },
    });
    const response = await handler(
      new Request("http://localhost/graphql/r/stream", {
        method: "POST",
        headers: {
          accept: "text/event-stream",
          "content-type": "application/json",
        },
        body: JSON.stringify({ query: "subscription { subscribeIndex }" }),
      }),
    );
    expect(response.headers.get("cache-control")).toContain("no-store");
    const events = await response.text();
    expect(events).toContain("visible");
    expect(events).not.toContain("withheld");
    expect(events).toContain("INDEX_DENIED");
  });

  it("combines proofs as the current subject and checks credentials again before release", async () => {
    const auth = {
      isCredentialValid: vi.fn().mockResolvedValue(false),
    } as unknown as AuthService;
    reactor.combine.mockResolvedValue("combined");
    const scope = new IndexHost({ read, authorization, auth }).start(
      req(user),
      [],
    );
    const tokens = ["a", "b"].map((indexBarrier) => ({
      version: 1 as const,
      createdAtUtcIso: "",
      coordinates: [],
      indexBarrier,
    }));
    expect(await scope.combineBarriers(tokens)).toBe("combined");
    expect(reactor.combine).toHaveBeenCalledWith(read, tokens, {
      address: user.address,
      key: user.appKey,
    });
    await expect(scope.release()).rejects.toMatchObject({
      code: "INDEX_DENIED",
    });
  });
  it.each(["workflow", "tool", "routed"] as const)(
    "admits only the approved %s dispatch, independent of request headers",
    async (kind) => {
      const host = new IndexHost({ read, authorization }, { routes });
      const request = req(user);
      request.headers.set("x-powerhouse-index-route", kind);
      const access = bind(host, request);
      expect(access.subject).toEqual({ address: "admin", key: "key" });
      expect(await access.admit(todo, id)).toBe(true);
      expect(await access.admit(todo, ["test/todo", 1, todo.name])).toBe(false);
      expect(
        await access.authorize(
          "d",
          "main",
          todo.dependencies[0],
          reactor.ancestors,
        ),
      ).toBe(true);
      const internal = req(user);
      setInternalIndexRoute(internal, { indexRoute: kind, user });
      expect(() => host.start(internal, []).typed()).toThrow(
        expect.objectContaining({ code: "INDEX_DENIED" }),
      );
      const approved = new IndexHost(
        { read, authorization },
        { routes: [{ kind, plans: [id] }] },
      );
      expect(() => approved.start(request, []).typed()).toThrow(
        expect.objectContaining({ code: "INDEX_DENIED" }),
      );
      expect(await bind(approved, internal).admit(todo, id)).toBe(true);
      const other = req(user);
      setInternalIndexRoute(other, {
        indexRoute: kind === "tool" ? "workflow" : "tool",
        user,
      });
      expect(() => approved.start(other, []).typed()).toThrow(
        expect.objectContaining({ code: "INDEX_DENIED" }),
      );
    },
  );

  it("pins a typed route to the digest approved at registration", async () => {
    const host = new IndexHost({ read, authorization }, { routes });
    host.validateRoutes([]);
    const replacement = sealIndexPlan({
      ...todo,
      key: [{ ...todo.key[0], direction: "desc" }],
    });
    expect(indexId(replacement)).toEqual(id);
    expect(await bind(host, req(user)).admit(replacement, id)).toBe(false);
    reactor.installed.mockReturnValueOnce([replacement]);
    expect(() => host.validateRoutes([])).toThrow("PH-DM-INDEX-BINDING");
  });

  it("will not use a standalone signer even if a resolver receives an unbound context", async () => {
    const raw = {
      queryIndex: vi.fn(),
      inspectIndexes: vi.fn(),
      explainIndex: vi.fn(),
      subscribeIndex: vi.fn(),
    };
    const exposed = withoutStandaloneIndexes(raw);
    expect(() =>
      typedIndexClient({ clients: { read: raw } } as unknown as Context),
    ).toThrow(expect.objectContaining({ code: "INDEX_DENIED" }));
    await expect(exposed.queryIndex(todo)).rejects.toMatchObject({
      code: "INDEX_DENIED",
    });
    expect(exposed.valueOf()).toBe(exposed);
    const facade = withoutStandaloneIndexes({
      read: { queryIndex: raw.queryIndex },
    });
    await expect(facade.read.queryIndex(todo)).rejects.toMatchObject({
      code: "INDEX_DENIED",
    });
    expect(Object.getOwnPropertyDescriptor(facade, "read")?.value).toBe(
      facade.read,
    );
    expect(raw.queryIndex).not.toHaveBeenCalled();
    const request = req();
    new IndexHost({ read, authorization }, { routes }).start(request, []);
    const context = bindIndexContext({ user } as Context, request);
    typedIndexClient({ ...context });
    expect(reactor.bind.mock.calls.at(-1)?.[1].subject).toEqual({});
  });

  it("denies operator privileges to a session with the operator's address", async () => {
    const adminOnly = createAuthorizationService({
      policy: AuthorizationPolicy.ADMIN_ONLY,
      admins: [user.address],
      defaultProtection: false,
    });
    const host = new IndexHost({ read, authorization: adminOnly }, { routes });
    expect(await bind(host, req(user)).admit(todo, id)).toBe(true);
    expect(await bind(host, req(session)).admit(todo, id)).toBe(false);
    expect(
      await bind(
        host,
        req({ ...session, hostSession: undefined } as typeof user),
      ).admit(todo, id),
    ).toBe(false);
    expect(await bind(host, req()).admit(todo, id)).toBe(false);
  });

  it("checks all inherited protection and grants again even when the ACL cache says open", async () => {
    const grant = new Map<string, "READ">([[user.address, "READ"]]);
    const snapshot = (key: string) =>
      new DocumentPermissionSnapshot(
        key,
        key === "parent",
        null,
        key === "parent" ? grant : new Map(),
        new Map(),
      );
    const permissions = {
      isProtectedWithAncestors: () => Promise.resolve(false),
      loadPermissionSnapshots: (ids: string[]) =>
        Promise.resolve(new Map(ids.map((key) => [key, snapshot(key)]))),
    } as unknown as DocumentPermissionService;
    const acl = createAuthorizationService(
      {
        policy: AuthorizationPolicy.DOCUMENT_PERMISSIONS,
        admins: [],
        defaultProtection: false,
      },
      permissions,
      () => Promise.resolve([]),
    );
    const host = new IndexHost(
      { read, authorization: acl, permissions },
      { routes },
    );
    reactor.ancestors.mockResolvedValue(["parent"]);
    const access = bind(host, req(user));
    const check = () =>
      access.authorize("root", "main", todo.dependencies[0], reactor.ancestors);
    expect(await check()).toBe(true);
    grant.clear();
    expect(await check()).toBe(false);
    reactor.ancestors.mockRejectedValueOnce(new Error("unavailable"));
    await expect(check()).rejects.toThrow("unavailable");
  });

  it("respects a fresh grant despite a stale denial and still requires custom host approval", async () => {
    reactor.ancestors.mockResolvedValue([]);
    const permissions = {
      isProtectedWithAncestors: () => Promise.resolve(true),
      getDocumentOwner: () => Promise.resolve(null),
      getUserPermission: () => Promise.resolve(null),
      loadPermissionSnapshots: () =>
        Promise.resolve(
          new Map([
            [
              "root",
              new DocumentPermissionSnapshot(
                "root",
                true,
                null,
                new Map([[user.address, "READ"]]),
                new Map(),
              ),
            ],
          ]),
        ),
    } as unknown as DocumentPermissionService;
    const acl = createAuthorizationService(
      {
        policy: AuthorizationPolicy.DOCUMENT_PERMISSIONS,
        admins: [],
        defaultProtection: true,
      },
      permissions,
      () => Promise.resolve([]),
    );
    const host = new IndexHost(
      { read, authorization: acl, permissions },
      { routes },
    );
    const check = () =>
      bind(host, req(user)).authorize(
        "root",
        "main",
        todo.dependencies[0],
        reactor.ancestors,
      );
    expect(await check()).toBe(true);
    acl.canReadFromSnapshots = undefined;
    expect(await check()).toBe(false);
    permissions.loadPermissionSnapshots = () => Promise.resolve(new Map());
    await expect(check()).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  });

  it("conjoins host restrictions and checks the credential at release", async () => {
    const auth = {
      isCredentialValid: vi.fn().mockResolvedValue(false),
    } as unknown as AuthService;
    const host = new IndexHost(
      { read, authorization, auth },
      {
        routes,
        admit: () => false,
        authorize: (_, doc) => doc !== "blocked",
      },
    );
    const access = bind(host, req(user));
    expect(await access.admit(todo, id)).toBe(false);
    expect(
      await access.authorize(
        "blocked",
        "main",
        todo.dependencies[0],
        reactor.ancestors,
      ),
    ).toBe(false);
    await expect(host.start(req(user), []).release()).rejects.toMatchObject({
      code: "INDEX_DENIED",
    });
  });
});

describe("cursor delivery", () => {
  it("keeps private list checks through null propagation without consuming other cursors", () => {
    const controller = new AbortController();
    const outer = new CursorDelivery(controller.signal);
    const parent = new CursorDelivery(controller.signal, outer);
    const nested = new CursorDelivery(controller.signal, parent);
    const list = vi.fn();
    const omitted = vi.fn();
    const terminal = vi.fn();
    nested.holdList(list);
    nested.track("missing", omitted);
    nested.track(undefined, terminal);
    nested.finish(null);
    expect(omitted).toHaveBeenCalledExactlyOnceWith(false);
    expect(terminal).toHaveBeenCalledExactlyOnceWith(false);
    parent.finish({ result: null });
    expect(list).not.toHaveBeenCalled();
    outer.finish({ unrelated: 1 });
    controller.abort();
    expect(list).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("only hands off a checked list and refunds it on cancellation", () => {
    const controller = new AbortController();
    const outer = new CursorDelivery(controller.signal);
    const failed = new CursorDelivery(controller.signal, outer);
    const checked = new CursorDelivery(controller.signal, outer);
    const abandoned = vi.fn();
    const held = vi.fn();
    failed.holdList(abandoned);
    checked.holdList(held);
    failed.finish();
    checked.finish(null);
    expect(abandoned).toHaveBeenCalledExactlyOnceWith(false);
    expect(held).not.toHaveBeenCalled();
    controller.abort();
    outer.finish({ result: null });
    expect(held).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("refunds a reservation that arrives after a sibling ended the response", () => {
    const signal = new AbortController().signal;
    const outer = new CursorDelivery(signal);
    const nested = new CursorDelivery(signal, outer);
    const held = vi.fn();
    const late = vi.fn();
    const outside = vi.fn();
    const joining = vi.fn();
    nested.track("held", held);
    outer.finish(null);
    expect(held).toHaveBeenCalledExactlyOnceWith(false);
    nested.track("late", late);
    outer.track("outside", outside);
    new CursorDelivery(signal, outer).track("joining", joining);
    expect(late).toHaveBeenCalledExactlyOnceWith(false);
    expect(outside).toHaveBeenCalledExactlyOnceWith(false);
    expect(joining).toHaveBeenCalledExactlyOnceWith(false);
    nested.finish({ nextCursor: "held" });
    outer.finish({ nextCursor: "outside" });
    expect(held).toHaveBeenCalledExactlyOnceWith(false);
    expect(outside).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("commits selected continuations only at the outer response and refunds every omitted alias", () => {
    const controller = new AbortController();
    const parent = new CursorDelivery(controller.signal);
    const nested = new CursorDelivery(controller.signal, parent);
    const one = Object.assign(vi.fn(), {
      status: vi.fn(() => "stale" as const),
    });
    const two = vi.fn();
    const terminal = vi.fn();
    nested.track("one", one);
    nested.track("two", two);
    nested.track(undefined, terminal);
    nested.finish({ byId: { after: "one", other: "two" } });
    expect(one).not.toHaveBeenCalled();
    parent.finish({ invoices: [{ continuation: "two" }] });
    controller.abort();
    expect(one.status).not.toHaveBeenCalled();
    expect(one).toHaveBeenCalledExactlyOnceWith(false);
    expect(two).toHaveBeenCalledExactlyOnceWith(true);
    expect(terminal).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("rechecks pending pins across subgraphs without replacing a valid predecessor", async () => {
    const signal = new AbortController().signal;
    const outer = new CursorDelivery(signal);
    const nested = new CursorDelivery(signal, outer);
    const ready = () =>
      Object.assign(vi.fn(), { status: () => "ready" as const });
    const first = ready();
    const last = ready();
    const stale = Object.assign(vi.fn(), { status: () => "stale" as const });
    const verify = vi.fn(() => Promise.resolve({}));
    const withdrawn = vi.fn(() =>
      Promise.reject(new IndexQueryError("INDEX_CURSOR_STALE")),
    );
    const alreadyGone = vi.fn(() => Promise.resolve());
    nested.track("a", first, withdrawn);
    nested.track(undefined, last, verify);
    nested.track("b", stale, alreadyGone);
    nested.finish({ after: ["a", "b"] });
    await outer.recheckSnapshots();
    outer.finish();
    expect(withdrawn).toHaveBeenCalledOnce();
    expect(verify).toHaveBeenCalledOnce();
    expect(alreadyGone).not.toHaveBeenCalled();
    expect(first).toHaveBeenCalledExactlyOnceWith(false);
    expect(last).toHaveBeenCalledExactlyOnceWith(false);
  });

  it.each(["restart", "stale"] as const)(
    "checks all selected positions before committing any (%s)",
    (status) => {
      const controller = new AbortController();
      const outer = new CursorDelivery(controller.signal);
      const nested = new CursorDelivery(controller.signal, outer);
      const first = vi.fn();
      const second = Object.assign(vi.fn(), { status: vi.fn(() => status) });
      nested.track("a", first);
      nested.track("b", second);
      const data = { first: { after: "a" }, second: { after: "b" } };
      nested.finish(data);
      expect(second.status).not.toHaveBeenCalled();
      expect(() => outer.finish(data)).toThrow(
        expect.objectContaining({
          code: status === "stale" ? "INDEX_CURSOR_STALE" : "INDEX_UNAVAILABLE",
        }),
      );
      expect(first).toHaveBeenCalledExactlyOnceWith(false);
      expect(second).toHaveBeenCalledExactlyOnceWith(false);
    },
  );

  it("discards remaining reservations even if a finalizer fails or the response can't be read", () => {
    for (const mode of ["error", "getter", "abort"]) {
      const controller = new AbortController();
      const delivery = new CursorDelivery(controller.signal);
      const other = vi.fn();
      delivery.track("a", () => {
        throw new Error("closed");
      });
      delivery.track("b", other);
      if (mode === "error")
        expect(() => delivery.finish({ after: "a" })).toThrow(
          expect.objectContaining({ code: "INDEX_UNAVAILABLE" }),
        );
      else if (mode === "getter")
        expect(() =>
          delivery.finish({
            get page() {
              throw new Error("closed");
            },
          }),
        ).toThrow("closed");
      controller.abort();
      expect(other).toHaveBeenCalledExactlyOnceWith(false);
    }
  });
});
