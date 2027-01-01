import {
  bindModelIndexes,
  openIndexPartition,
  ReactorBuilder,
  ReactorClientBuilder,
  revokeIndexBarrier,
  supportsModelIndexes,
  type InProcessReactorClientModule,
} from "@powerhousedao/reactor";
import { indexId } from "document-model";
import { testSigner } from "@powerhousedao/shared/testing";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  fromReactorClient,
  IndexBarrierCoordinator,
  IndexOwnership,
  MemoryIndexOwnershipJournal,
  RoutingReactorClient,
  type IndexDelegation,
  type IndexOwnershipParticipant,
  type RoutedIndexCaller,
  type RoutedIndexOwner,
  type RoutingIndexOptions,
} from "../../src/index.js";
import { IN_PROCESS, memoryInfo } from "../stubs.js";
import {
  arms,
  byLabel,
  indexPackage,
  Invoice,
  invoiceValues,
  joined,
  owners,
  plans,
  privateLabel,
  revenue,
  search,
  vectors,
  totals,
} from "./plans.js";

describe("managed routing over independent Reactor stores", () => {
  const hosts = new Map<string, InProcessReactorClientModule>();
  const seeds = new Map<
    string,
    ReturnType<typeof Invoice.utils.createDocument>
  >();
  // Keep placement through host shutdown. Projection cleanup can still
  // need the owner after a document delete becomes readable.
  const authority = new Map<string, string>();
  let subject: RoutedIndexCaller["subject"];
  const expiresAt = Date.now() + 600_000;
  let first = "";
  let second = "";
  const disabled = new Set<string>();
  const revoked = new Set<string>();
  const policyRevisions = new Map<string, number>();
  function setOwnerRevoked(owner: string, denied: boolean) {
    if (denied) revoked.add(owner);
    else revoked.delete(owner);
    policyRevisions.set(owner, (policyRevisions.get(owner) ?? 0) + 1);
  }
  const reconcile = new Map<string, () => Promise<void>>();
  const encode = vi.fn((_owner: string, _text: string) => [1, 0]);

  beforeAll(async () => {
    const signer = await testSigner();
    subject = { address: signer.user?.address, key: signer.app?.key };
    for (const owner of owners) {
      const builder = new ReactorBuilder()
        .withIndexPolicy({
          tenant: "billing",
          revision: "1",
          allow: () => !revoked.has(owner),
          authorizationRevision: () => policyRevisions.get(owner) ?? 0,
          onChange(fn) {
            reconcile.set(owner, fn);
            return () => reconcile.delete(owner);
          },
          get embeddings() {
            return disabled.has(owner)
              ? []
              : [
                  {
                    model: "tiny",
                    revision: "v1",
                    dimensions: 2,
                    plan: indexId(vectors),
                    planDigest: vectors.planDigest,
                    embed: (text: string) => encode(owner, text),
                  },
                ];
          },
        })
        .withDocumentModelSources([Invoice])
        .withModelIndexes(indexPackage);
      const host = await new ReactorClientBuilder()
        .withReactorBuilder(builder)
        .withSigner(signer)
        .buildModule();
      hosts.set(owner, host);
    }
    async function add(
      owner: string,
      label: string,
      amount: number,
      tag: string,
      link?: string,
    ) {
      const host = hosts.get(owner)!;
      const seed = Invoice.utils.createDocument();
      const created = await (await host.write.create(seed)).readable;
      const id = created.documentId;
      seeds.set(id, seed);
      authority.set(id, owner);
      await (
        await host.write.execute(id, "main", [
          Invoice.actions.update(invoiceValues(label, amount, tag, link)),
        ])
      ).readable;
      return id;
    }
    first = await add("east", "A", 60, "A", "B");
    second = await add("west", "B", 60, "B");
    await add("east", "C", 0, "B");
  });
  afterAll(async () => {
    for (const host of hosts.values()) await host.reactorModule?.shutdown();
  });

  function fixture(
    overrides: Partial<RoutingIndexOptions> = {},
    backends: ReadonlyMap<string, InProcessReactorClientModule> = hosts,
  ) {
    const denied = new Set<string>();
    const delegated: IndexDelegation[] = [];
    const caller: RoutedIndexCaller = {
      subject,
      tenant: "billing",
      binding: "session-1",
      expiresAt,
      authorize: (id) => !denied.has(id),
      admit: () => true,
      audience: () => false,
    };
    const options: RoutingIndexOptions = {
      host: "reporter",
      route: "typed",
      tenant: "billing",
      plans,
      caller: () => caller,
      owners: Object.fromEntries(
        owners.map((name) => [
          name,
          {
            tenant: "billing",
            authorizeTransfer(request: IndexDelegation) {
              delegated.push(request);
              return {
                ...caller,
                subject: request.subject,
                binding: request.binding,
                authorize: () => true,
              };
            },
          },
        ]),
      ),
      placement: {
        capture: () => ({
          tenant: "billing",
          owners,
          epoch: "1",
          current: () => true,
          ownerOf: (id) => authority.get(id),
        }),
      },
      ...overrides,
    };
    const router = new RoutingReactorClient(
      [...backends].map(([name, host]) => ({
        name,
        backend: fromReactorClient(host.client),
        facts: memoryInfo(),
        reach: IN_PROCESS,
        refusesMisroutes: false,
      })),
      { indexes: options },
    );
    const { read } = router;
    if (!supportsModelIndexes(router) || !supportsModelIndexes(read))
      throw new Error("Managed route unavailable");
    return { router, read, denied, delegated, caller, options };
  }

  function coordination() {
    const origins = Object.fromEntries(
      [...hosts].map(([name, host]) => [name, host.reactorModule!.database]),
    );
    const barriers = new IndexBarrierCoordinator({
      tenant: "billing",
      host: "reporter",
      route: "typed",
      origins,
      irrelevant: ({ origin, owner, occurrences }) =>
        owner !== origin &&
        occurrences.every(
          (event) =>
            !event.relationship &&
            event.scope === "global" &&
            authority.get(event.documentId) === origin,
        ),
    });
    return { barriers, origins };
  }

  it("keeps reader snapshot budgets stable across denied rows from two real owners", async ({
    onTestFinished,
  }) => {
    const signer = await testSigner();
    const stores = new Map<string, InProcessReactorClientModule>();
    const ids: string[] = [];
    const deniedIds: string[] = [];
    const maxCursorBytes = 32_768;
    onTestFinished(async () => {
      for (const host of stores.values()) await host.reactorModule!.shutdown();
      for (const id of [...ids, ...deniedIds]) authority.delete(id);
    });
    const create = async (owner: string) => {
      const host = stores.get(owner)!;
      const { documentId } = await (
        await host.write.create(Invoice.utils.createDocument())
      ).readable;
      authority.set(documentId, owner);
      return documentId;
    };
    for (const owner of owners) {
      const builder = new ReactorBuilder()
        .withIndexPolicy({
          tenant: "billing",
          revision: "1",
          limits: { maxCursorBytes },
        })
        .withExecutorConfig({ maxConcurrency: 4 })
        .withDocumentModelSources([Invoice]);
      const host = await new ReactorClientBuilder()
        .withReactorBuilder(builder)
        .withSigner(signer)
        .buildModule();
      stores.set(owner, host);
      ids.push(await create(owner));
      await vi.waitFor(() => host.read.queryIndex(byLabel), {
        timeout: 10_000,
      });
    }
    const page = async () => {
      const { read, denied } = fixture({}, stores);
      for (const id of deniedIds) denied.add(id);
      const firstPage = await read.queryIndex(byLabel, {
        limit: 1,
        snapshot: true,
      });
      const next = await firstPage.next!();
      expect(next.next).toBeUndefined();
      const documents = [
        firstPage.results[0].documentId,
        next.results[0].documentId,
      ];
      expect(documents).toEqual(ids.toSorted());
      return { documents, firstPage, denied };
    };
    const original = await page();
    for (let i = 0; i < 48; i++)
      deniedIds.push(
        ...(await Promise.all(
          owners.flatMap((owner) => [create(owner), create(owner)]),
        )),
      );
    const pinned = await page();
    expect(pinned.documents).toEqual(original.documents);
    pinned.denied.delete(deniedIds[0]);
    await expect(pinned.firstPage.next!()).rejects.toMatchObject({
      code: "INDEX_CURSOR_STALE",
    });
    const bounded = fixture({ maxCursorBytes }, stores);
    for (const id of deniedIds) bounded.denied.add(id);
    await expect(
      bounded.read.queryIndex(byLabel, { limit: 1, snapshot: true }),
    ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  });

  it("binds all signed owner proofs to a single continuation and rechecks them without public coordinates", async () => {
    const { barriers, origins } = coordination();
    const { read, router, caller } = fixture({ barriers });
    const east = await (
      await router.write.execute(first, "main", [
        Invoice.actions.update(invoiceValues("A", 60, "A", "B")),
      ])
    ).readable;
    const west = await (
      await router.write.execute(second, "main", [
        Invoice.actions.update(invoiceValues("B", 60, "B")),
      ])
    ).readable;
    const token = await router.write.combineWriteTokens([
      east.token,
      west.token,
    ]);
    expect(token.indexBarrier).toBeTruthy();
    expect(token.indexBarrier).not.toBe(east.token.indexBarrier);
    expect(token.indexBarrier).not.toBe(west.token.indexBarrier);
    const query = { limit: 1, consistencyToken: { ...token, coordinates: [] } };
    const firstPage = await read.queryIndex(byLabel, query);
    expect(firstPage.results[0].documentId).toBe(first);
    expect((await firstPage.next!()).results[0].documentId).toBe(second);
    const foreign = fixture({
      barriers,
      caller: () => ({ ...caller, binding: "another-session" }),
    });
    await expect(foreign.read.queryIndex(byLabel, query)).rejects.toMatchObject(
      { code: "INDEX_UNAVAILABLE" },
    );
    const legacy = {
      version: 1 as const,
      createdAtUtcIso: "",
      coordinates: [],
    };
    await expect(
      router.write.combineWriteTokens([east.token, legacy]),
    ).rejects.toMatchObject({
      code: "INDEX_CAPABILITY_MISSING",
      repair: "checkOutcome",
      retryable: false,
    });
    const raw = await hosts.get("east")!.read.getJobStatus(east.job.id);
    expect(east.token.indexBarrier).not.toBe(raw.consistencyToken.indexBarrier);
    await revokeIndexBarrier(origins.east, raw.consistencyToken.indexBarrier!);
    await expect(firstPage.next!()).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
    await expect(
      read.queryIndex(byLabel, {
        ...query,
        cursor: firstPage.nextCursor,
        consistencyToken: west.token,
      }),
    ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  });

  it("returns one caller-bound proof through write stages and job lookups and withholds it on a session change", async () => {
    const { barriers } = coordination();
    const { caller } = fixture();
    let binding = caller.binding;
    const { read, router } = fixture({
      barriers,
      caller: () => ({ ...caller, binding }),
    });
    const handle = await router.write.execute(first, "main", [
      Invoice.actions.update(invoiceValues("A", 60, "A", "B")),
    ]);
    const written = await handle.written;
    const readable = await handle.readable;
    const ref = readable.token.indexBarrier;
    expect(ref).toBeTruthy();
    expect(written.token.indexBarrier).toBe(ref);
    expect(written.job.consistencyToken.indexBarrier).toBe(ref);
    expect(
      (await read.getJobStatus(handle.jobId)).consistencyToken.indexBarrier,
    ).toBe(ref);
    expect(
      (await read.waitForJob(written.job)).consistencyToken.indexBarrier,
    ).toBe(ref);
    expect(
      (await read.queryIndex(byLabel, { consistencyToken: readable.token }))
        .results,
    ).toHaveLength(3);
    const other = fixture({ barriers });
    expect(
      (await other.read.getJobStatus(handle.jobId)).consistencyToken
        .indexBarrier,
    ).toBeUndefined();
    binding = "unrelated-session";
    expect(
      (await read.getJobStatus(handle.jobId)).consistencyToken.indexBarrier,
    ).toBeUndefined();
    expect(
      (await read.waitForJob(written.job)).consistencyToken.indexBarrier,
    ).toBeUndefined();
    const withheld = await handle.readable;
    expect(withheld.token.indexBarrier).toBeUndefined();
    expect(withheld.job.consistencyToken.coordinates).toEqual([]);
    await expect(
      read.queryIndex(byLabel, { consistencyToken: readable.token }),
    ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
    await expect(
      router.write.combineWriteTokens([readable.token]),
    ).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
      repair: "checkOutcome",
    });
  });

  it("binds job, batch and per-key receipt tokens to the same writer for all accepted jobs", async () => {
    const { barriers } = coordination();
    const { caller } = fixture();
    let active = true;
    const { read, router } = fixture({
      barriers,
      caller: () => (active ? caller : undefined),
    });
    const third = [...authority.keys()].find(
      (id) => id !== first && id !== second,
    )!;
    const batch = await router.write.executeBatch({
      jobs: [
        {
          key: "one",
          documentId: first,
          branch: "main",
          scope: "global",
          actions: [Invoice.actions.update(invoiceValues("A", 60, "A", "B"))],
          dependsOn: [],
        },
        {
          key: "two",
          documentId: third,
          branch: "main",
          scope: "global",
          actions: [Invoice.actions.update(invoiceValues("C", 0, "B"))],
          dependsOn: [],
        },
      ],
    });
    const written = await batch.written;
    const readable = await batch.readable;
    for (const [key, handle] of Object.entries(batch.handles)) {
      const proof = written[key].token.indexBarrier;
      expect(proof).toBeTruthy();
      expect(readable[key].token.indexBarrier).toBe(proof);
      expect((await handle.readable).token.indexBarrier).toBe(proof);
      expect(
        (await read.getJobStatus(handle.jobId)).consistencyToken.indexBarrier,
      ).toBe(proof);
    }
    const token = await router.write.combineWriteTokens(
      Object.values(readable).map((r) => r.token),
    );
    expect(
      (await read.queryIndex(revenue, { consistencyToken: token })).results[0]
        .value.total,
    ).toBe("120");
    active = false;
    expect((await batch.readable).one.token.indexBarrier).toBeUndefined();
    expect(
      (await batch.handles.two.written).job.consistencyToken.indexBarrier,
    ).toBeUndefined();
  });

  it("authorizes the route and combines contributions before having, counts and seeks", async () => {
    const { read, router, delegated, denied } = fixture();
    const catalog = await router.inspectIndexes();
    expect(catalog.entries.map((entry) => entry.id.at(-1))).toContain(
      "revenue",
    );
    expect(catalog.entries.map((entry) => entry.id.at(-1))).not.toContain(
      "privateLabel",
    );
    expect(
      catalog.entries.find((entry) => entry.id.at(-1) === "revenue")?.modes,
    ).toMatchObject({ consistency: ["complete"], subscribe: false });
    await expect(read.queryIndex(privateLabel)).rejects.toMatchObject({
      code: "INDEX_DENIED",
    });
    expect(
      (await read.queryIndex(byLabel, { cursor: undefined, limit: undefined }))
        .results,
    ).toHaveLength(3);
    await expect(
      read.queryIndex(byLabel, { prefix: [undefined as unknown as string] }),
    ).rejects.toMatchObject({ code: "INDEX_INVALID_QUERY" });
    expect((await read.queryIndex(revenue)).results).toEqual([
      { key: ["USD"], value: { total: "120", tags: "2" } },
    ]);
    const page = await router.queryIndex(byLabel, { limit: 1 });
    expect(page.results).toEqual([
      { key: ["A"], branch: "main", documentId: first, value: { amount: 60 } },
    ]);
    expect((await page.next!()).results[0].documentId).toBe(second);
    denied.add(second);
    expect((await page.next!()).results[0].key).toEqual(["C"]);
    expect((await read.queryIndex(revenue)).results).toEqual([]);
    expect((await read.queryIndex(totals)).results).toEqual([
      { key: [], value: { rows: "2", total: 60, tags: "2" } },
    ]);
    expect(
      delegated.some(
        (request) =>
          request.query?.limit === 1 &&
          request.owner === "west" &&
          request.subject.key === subject.key &&
          request.deadline <= request.expiresAt,
      ),
    ).toBe(true);
  });

  it("takes the final storage cut after a sibling finishes its asynchronous confirmation", async () => {
    const { options } = fixture();
    const east = hosts.get("east")!;
    const { documentId } = await (
      await east.write.create(Invoice.utils.createDocument())
    ).readable;
    authority.set(documentId, "east");
    const deleted = vi.fn(async () => {
      await (
        await east.write.deleteDocument(documentId)
      ).readable;
    });
    const confirmed = Promise.withResolvers<void>();
    function owner(name: string): RoutedIndexOwner {
      return {
        ...options.owners[name],
        bind(_request, access) {
          const bound = bindModelIndexes(hosts.get(name)!.read, {
            ...access,
            observeRelease(check) {
              access.observeRelease?.(async (signal) => {
                const ok = await check(signal);
                if (name === "east") confirmed.resolve();
                else {
                  await confirmed.promise;
                  if (!deleted.mock.calls.length) await deleted();
                }
                return ok;
              });
            },
          });
          return {
            inspectIndexes: () => bound.inspectIndexes(),
            open: (handle, args) => openIndexPartition(bound, handle, args),
          };
        },
      };
    }
    try {
      await (
        await east.write.execute(documentId, "main", [
          Invoice.actions.update(invoiceValues("D", 30, "B")),
        ])
      ).readable;
      const { read } = fixture({
        owners: { east: owner("east"), west: owner("west") },
      });
      const page = await read.queryIndex(byLabel, { snapshot: true });
      expect(deleted).toHaveBeenCalledOnce();
      expect(page.results.map((hit) => hit.documentId)).not.toContain(
        documentId,
      );
      expect(page.results).toHaveLength(3);
    } finally {
      if (!deleted.mock.calls.length) await deleted();
    }
  });

  it("confirms stored owner decisions after the last route admission", async () => {
    const { caller, read } = fixture();
    const east = hosts.get("east")!;
    const { documentId } = await (
      await east.write.create(Invoice.utils.createDocument())
    ).readable;
    authority.set(documentId, "east");
    const remove = vi.fn(async () => {
      await (
        await east.write.deleteDocument(documentId)
      ).readable;
    });
    try {
      await (
        await east.write.execute(documentId, "main", [
          Invoice.actions.update(invoiceValues("D", 30, "B")),
        ])
      ).readable;
      const admit = vi.spyOn(caller, "admit");
      const ids = async () =>
        (await read.queryIndex(byLabel, {})).results.map(
          (hit) => hit.documentId,
        );
      expect(await ids()).toContain(documentId);
      let remaining = admit.mock.calls.length;
      admit.mockImplementation(async () => {
        if (--remaining === 0) await remove();
        return true;
      });
      const results = await ids();
      expect(remove).toHaveBeenCalledOnce();
      expect(results).not.toContain(documentId);
      expect(results).toHaveLength(3);
    } finally {
      if (!remove.mock.calls.length) await remove();
    }
  });

  it.each(["owner", "caller"] as const)(
    "rechecks a %s revision changed during final route admission",
    async (side) => {
      let revision = 0;
      let at = 0;
      let limit = Infinity;
      const allow = (id: string) => revision === 0 || id !== first;
      const { caller, read, options } = fixture();
      if (side === "caller") {
        caller.authorizationRevision = () => revision;
        caller.authorize = allow;
      } else {
        const owner = options.owners.east;
        const grant = owner.authorizeTransfer.bind(owner);
        owner.authorizeTransfer = async (request, signal) => {
          const access = await grant(request, signal);
          return (
            access && {
              ...access,
              authorize: allow,
              authorizationRevision: () => revision,
            }
          );
        };
      }
      const admit = vi.spyOn(caller, "admit").mockImplementation(() => {
        if (++at === limit) revision++;
        return true;
      });
      const load = async () =>
        (await read.queryIndex(byLabel, {})).results.map((hit) => hit.key[0]);
      expect(await load()).toEqual(["A", "B", "C"]);
      limit = admit.mock.calls.length;
      at = 0;
      expect(await load()).toEqual(["B", "C"]);
      expect(revision).toBe(1);
    },
  );

  it.each(["query", "next", "snapshot", "explain", "subscribe"] as const)(
    "checks the Reactor owner's policy after final caller admission for %s",
    async (operation) => {
      const { read, caller } = fixture({ watch: () => () => {} });
      const admit = vi.spyOn(caller, "admit");
      async function prepare() {
        if (operation === "next" || operation === "snapshot") {
          const page = await read.queryIndex(byLabel, {
            limit: 1,
            snapshot: operation === "snapshot",
          });
          return page.next!;
        }
        if (operation === "explain")
          return () => read.explainIndex(byLabel, {});
        if (operation === "subscribe") {
          return async () => {
            const result = await read.subscribeIndex(
              byLabel,
              {},
              {
                invalidate: vi.fn(),
                error: vi.fn(),
              },
            );
            result.unsubscribe();
            return result.page;
          };
        }
        return () => read.queryIndex(byLabel, {});
      }
      const baseline = await prepare();
      admit.mockClear();
      await baseline();
      let remaining = admit.mock.calls.length;
      const next = await prepare();
      admit.mockImplementation(() => {
        if (--remaining === 0) setOwnerRevoked("east", true);
        return true;
      });
      try {
        await expect(next()).rejects.toMatchObject({ code: "INDEX_DENIED" });
        expect(revoked.has("east")).toBe(true);
      } finally {
        setOwnerRevoked("east", false);
      }
    },
  );

  it.each(["query", "subscribe"] as const)(
    "checks encoder withdrawal during the last caller admission for %s",
    async (operation) => {
      const { caller, read } = fixture({ watch: () => () => {} });
      const admit = vi.spyOn(caller, "admit");
      const run = async () => {
        const query = { search: { text: "invoice" } };
        if (operation === "query") return read.queryIndex(vectors, query);
        const result = await read.subscribeIndex(vectors, query, {
          invalidate: vi.fn(),
          error: vi.fn(),
        });
        result.unsubscribe();
        return result.page;
      };
      await run();
      let remaining = admit.mock.calls.length;
      admit.mockImplementation(async () => {
        if (--remaining === 0) {
          disabled.add("west");
          await reconcile.get("west")!();
        }
        return true;
      });
      try {
        await expect(run()).rejects.toMatchObject({
          code: "INDEX_CAPABILITY_MISSING",
        });
        expect(disabled.has("west")).toBe(true);
      } finally {
        if (disabled.delete("west")) await reconcile.get("west")!();
      }
    },
  );

  it("rechecks an explained failure repaired by the last route admission", async () => {
    const { caller, read } = fixture();
    const east = hosts.get("east")!;
    await east.read.queryIndex(byLabel, { consistency: "complete" });
    const db = east.reactorModule!.database;
    const input = await db
      .selectFrom("IndexInput as i")
      .innerJoin("IndexCatalog as c", "c.generation", "i.generation")
      .select("i.id")
      .where("c.digest", "=", byLabel.planDigest)
      .where("c.status", "=", "active")
      .where("i.documentId", "=", first)
      .where("i.outcome", "=", "published")
      .executeTakeFirstOrThrow();
    const repair = () =>
      db
        .updateTable("IndexInput")
        .set({ outcome: "published", failure: null })
        .where("id", "=", input.id)
        .execute();
    const report = () => read.explainIndex(byLabel, {}, { documentId: first });
    try {
      await db
        .updateTable("IndexInput")
        .set({ outcome: "failed", failure: "PH-DM-INDEX-LIMIT" })
        .where("id", "=", input.id)
        .execute();
      const admits = vi.spyOn(caller, "admit");
      expect((await report()).failure?.code).toBe("PH-DM-INDEX-LIMIT");
      let remaining = admits.mock.calls.length;
      admits.mockImplementation(async () => {
        if (--remaining === 0) await repair();
        return true;
      });
      expect((await report()).failure).toBeNull();
      expect(remaining).toBeLessThanOrEqual(0);
    } finally {
      await repair();
    }
  });

  it.each(["caller", "owner", "encoder"] as const)(
    "drops earlier catalog metadata when %s changes during the last admission",
    async (side) => {
      const { read, caller, options } = fixture({
        plans: [vectors, byLabel].map((handle) => ({
          handle,
          owners,
          publication: "billing-v1",
        })),
      });
      let revision = 0;
      let remaining = Infinity;
      const allow = (name: string) => revision === 0 || name !== vectors.name;
      if (side === "caller") caller.authorizationRevision = () => revision;
      if (side === "owner") {
        const owner = options.owners.east;
        const grant = owner.authorizeTransfer.bind(owner);
        owner.authorizeTransfer = async (request, signal) => {
          const access = await grant(request, signal);
          return (
            access && {
              ...access,
              authorizationRevision: () => revision,
              admit: (handle) => allow(handle.name),
            }
          );
        };
      }
      const admit = vi
        .spyOn(caller, "admit")
        .mockImplementation(async (handle) => {
          if (--remaining === 0) {
            if (side === "encoder") {
              disabled.add("west");
              await reconcile.get("west")!();
            } else revision++;
          }
          return side !== "caller" || allow(handle.name);
        });
      const inspect = async () => {
        const { entries } = await read.inspectIndexes();
        expect(entries.some((item) => item.id.at(-1) === byLabel.name)).toBe(
          true,
        );
        return entries.find((item) => item.id.at(-1) === vectors.name);
      };
      try {
        expect((await inspect())?.modes.textEmbeddings).toEqual([0]);
        remaining = admit.mock.calls.length;
        const result = await inspect();
        expect(remaining).toBeLessThanOrEqual(0);
        if (side === "encoder") {
          expect(result).toBeDefined();
          expect(result?.modes.textEmbeddings ?? []).toEqual([]);
        } else expect(result?.id).toBeUndefined();
      } finally {
        if (disabled.delete("west")) await reconcile.get("west")!();
      }
    },
  );

  it("explains live encoder availability after the last admission without encoding the query", async () => {
    const { caller, read } = fixture();
    const report = () =>
      read.explainIndex(vectors, { search: { vector: [1, 0] } });
    const admits = vi.spyOn(caller, "admit");
    expect((await report()).modes.textEmbeddings).toEqual([0]);
    let remaining = admits.mock.calls.length;
    try {
      admits.mockImplementation(async () => {
        if (--remaining === 0) {
          disabled.add("west");
          await reconcile.get("west")!();
        }
        return true;
      });
      expect((await report()).modes.textEmbeddings ?? []).toEqual([]);
      expect(remaining).toBeLessThanOrEqual(0);
    } finally {
      disabled.delete("west");
      await reconcile.get("west")!();
    }
  });

  it("requires the same vector on each owner and pins it across live continuations", async () => {
    const { read } = fixture();
    const options = { search: { text: "top" }, limit: 1 };
    const entry = (await read.inspectIndexes()).entries.find(
      (e) => e.id.at(-1) === vectors.name,
    );
    expect(entry).toMatchObject({
      signature: {
        search: {
          kind: "vector",
          model: "tiny",
          revision: "v1",
          dimensions: 2,
        },
      },
      modes: { textEmbeddings: [0] },
    });
    await read.explainIndex(vectors, options);
    expect(encode).not.toHaveBeenCalled();
    const firstPage = await read.queryIndex(vectors, options);
    expect(firstPage.results).toEqual(
      (await read.queryIndex(vectors, { limit: 1, search: { vector: [1, 0] } }))
        .results,
    );
    expect(encode.mock.calls.map(([owner]) => owner).sort()).toEqual(
      [...owners].sort(),
    );
    encode.mockImplementationOnce(() => [-1, 0]);
    await expect(read.queryIndex(vectors, options)).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
    encode.mockImplementation(() => [0, 1]);
    try {
      await expect(firstPage.next!()).rejects.toMatchObject({
        code: "INDEX_CURSOR_STALE",
      });
    } finally {
      encode.mockImplementation(() => [1, 0]);
    }
  });

  it("reacts to a signed publication using both owner feeds and ranks only released text inputs", async () => {
    const watchers = new Set<() => void>();
    const { read, router, denied } = fixture({
      watch(notify) {
        watchers.add(notify);
        return () => watchers.delete(notify);
      },
    });
    const query = {
      search: { text: "release notes", mode: "phrase" as const },
    };
    const changed = Promise.withResolvers<void>();
    const registration = await read.subscribeIndex(search, query, {
      invalidate: () => changed.resolve(),
      error: (err) => changed.reject(new Error(err.code)),
    });
    const write = async (name: string) => {
      const receipt = await router.write.execute(second, "main", [
        Invoice.actions.update(invoiceValues(name, 60, "B")),
      ]);
      await receipt.readable;
    };
    try {
      expect(registration.page.results).toEqual([]);
      expect(watchers.size).toBe(1);
      await write("Release notes");
      await changed.promise;
      expect(watchers.size).toBe(0);
      expect((await read.queryIndex(search, query)).results).toMatchObject([
        { documentId: second, score: 1 },
      ]);
      denied.add(second);
      expect((await read.queryIndex(search, query)).results).toEqual([]);
    } finally {
      registration.unsubscribe();
      denied.clear();
      await write("B");
      expect((await read.queryIndex(search, query)).results).toEqual([]);
    }
  });

  it("retains the private join grain and the result arm over one-hit live pages", async () => {
    const { read } = fixture();
    const page = await read.queryIndex(joined, { limit: 1 });
    expect(page.results).toEqual([
      { key: ["A"], documentId: first, branch: "main" },
    ]);
    const another = await page.next!();
    expect(another.results).toEqual(page.results);
    expect(another.next).toBeUndefined();
    const reversed = await read.queryIndex(arms, {
      direction: "desc",
      limit: 1,
    });
    expect(reversed.results).toEqual([
      { arm: 1, key: [], value: { count: "3" } },
    ]);
    expect((await reversed.next!()).results).toEqual([
      { arm: 0, key: [], value: { count: "3" } },
    ]);
  });

  it("accepts a proven prior occurrence but refuses a later one against the pinned store cut", async () => {
    const { barriers } = coordination();
    const { read, router } = fixture({ barriers });
    const rewrite = async () => {
      const handle = await router.write.execute(second, "main", [
        Invoice.actions.update(invoiceValues("B", 60, "B")),
      ]);
      return (await handle.readable).token;
    };
    const prior = await rewrite();
    const page = await read.queryIndex(byLabel, { snapshot: true, limit: 1 });
    const later = await rewrite();
    const args = { snapshot: true, limit: 1, cursor: page.nextCursor };
    await expect(
      read.explainIndex(byLabel, { ...args, consistencyToken: later }),
    ).rejects.toMatchObject({ code: "INDEX_CURSOR_STALE" });
    expect(
      (await read.queryIndex(byLabel, { ...args, consistencyToken: prior }))
        .results[0].documentId,
    ).toBe(second);
    await expect(
      read.queryIndex(byLabel, { ...args, consistencyToken: later }),
    ).rejects.toMatchObject({ code: "INDEX_CURSOR_STALE" });
    await expect(
      read.queryIndex(byLabel, {
        ...args,
        consistencyToken: { ...later, indexBarrier: "unknown" },
      }),
    ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  });

  it("preserves the pinned key after a write and fences the snapshot after a revoke", async () => {
    const { read, router, denied } = fixture();
    const pinned = await read.queryIndex(byLabel, { snapshot: true, limit: 1 });
    const live = await read.queryIndex(byLabel, { limit: 1 });
    const write = async (label: string) => {
      const receipt = await router.write.execute(second, "main", [
        Invoice.actions.update(invoiceValues(label, 60, "B")),
      ]);
      return receipt.readable;
    };
    try {
      const receipt = await write("Z");
      expect(receipt.token.indexBarrier).toBeTruthy();
      expect((await pinned.next!()).results[0].key).toEqual(["B"]);
      expect((await live.next!()).results[0].key).toEqual(["C"]);
      denied.add(second);
      await expect(pinned.next!()).rejects.toMatchObject({
        code: "INDEX_CURSOR_STALE",
      });
    } finally {
      await write("B");
    }
  });

  it("recomputes a total when an owner loses access after reading and before the other replies", async () => {
    const { options } = fixture();
    const visible = new Set(authority.keys());
    const east = Promise.withResolvers<void>();
    let revoked = false;
    function participant(name: string): RoutedIndexOwner {
      return {
        ...options.owners[name],
        bind(_request, access) {
          const bound = bindModelIndexes(hosts.get(name)!.read, access);
          return {
            inspectIndexes: () => bound.inspectIndexes(),
            async open(handle, args) {
              const partition = await openIndexPartition(bound, handle, args);
              return {
                ...partition,
                async read(proofs, owns) {
                  if (name === "west" && !revoked) {
                    await east.promise;
                    visible.delete(first);
                    revoked = true;
                  }
                  const result = await partition.read(proofs, owns);
                  if (name === "east") east.resolve();
                  return result;
                },
              };
            },
          };
        },
      };
    }
    const { read } = fixture({
      caller: () => ({
        ...options.caller()!,
        authorize: (id) => visible.has(id),
      }),
      owners: { east: participant("east"), west: participant("west") },
    });
    expect((await read.queryIndex(totals)).results).toEqual([
      { key: [], value: { rows: "2", total: 60, tags: "1" } },
    ]);
    expect(revoked).toBe(true);
  });

  it("refreshes fixed owner policy decisions when authorizing a pinned continuation", async () => {
    const { options, caller } = fixture();
    let permit = true;
    const { read } = fixture({
      owners: {
        ...options.owners,
        west: {
          ...options.owners.west,
          authorizeTransfer(request) {
            const granted = permit;
            return {
              ...caller,
              subject: request.subject,
              binding: request.binding,
              authorize: () => granted,
            };
          },
        },
      },
    });
    const pinned = await read.queryIndex(byLabel, { snapshot: true, limit: 1 });
    permit = false;
    await expect(pinned.next!()).rejects.toMatchObject({
      code: "INDEX_CURSOR_STALE",
    });
    expect((await read.queryIndex(totals)).results[0].value.total).toBe(60);
    permit = true;
    await expect(pinned.next!()).rejects.toMatchObject({
      code: "INDEX_CURSOR_STALE",
    });
  });

  it("invalidates live and pinned continuations when an otherwise compatible reader is replaced", async () => {
    const { options } = fixture();
    let active = "east";
    const { read } = fixture({
      owners: {
        ...options.owners,
        east: {
          ...options.owners.east,
          bind(_delegation, access) {
            const bound = bindModelIndexes(hosts.get(active)!.read, access);
            return {
              inspectIndexes: () => bound.inspectIndexes(),
              open: (handle, args) => openIndexPartition(bound, handle, args),
            };
          },
        },
      },
    });
    const live = await read.queryIndex(byLabel, { limit: 1 });
    const snapshot = await read.queryIndex(byLabel, {
      limit: 1,
      snapshot: true,
    });
    active = "west";
    await expect(live.next!()).rejects.toMatchObject({
      code: "INDEX_CURSOR_STALE",
    });
    await expect(snapshot.next!()).rejects.toMatchObject({
      code: "INDEX_CURSOR_STALE",
    });
  });

  it("preserves a single contribution during real replica staging, handoff and re-entry", async () => {
    const journal = new MemoryIndexOwnershipJournal("billing", owners);
    const participant: IndexOwnershipParticipant = {
      async apply(step) {
        const target = hosts.get(step.owner)!;
        if (step.step === "stage" && step.owner === "west") {
          await (
            await target.write.create(seeds.get(first)!)
          ).readable;
          await (
            await target.write.execute(first, "main", [
              Invoice.actions.update(invoiceValues("A", 60, "A", "B")),
            ])
          ).readable;
        }
        const value =
          await target.read.get<
            ReturnType<typeof Invoice.utils.createDocument>
          >(first);
        return {
          requestId: step.requestId,
          cut: JSON.stringify(value.state.global),
        };
      },
    };
    const ownership = new IndexOwnership(journal, {
      east: participant,
      west: participant,
    });
    for (const [documentId, owner] of authority)
      await ownership.claim({ documentId, branch: "main" }, owner);
    const { read, router } = fixture({ placement: ownership });
    const local = fixture({
      plans: plans.map((plan) => ({ ...plan, owners: ["east"] })),
      placement: ownership,
    });
    const keys = async () =>
      (await read.queryIndex(byLabel, { consistency: "complete" })).results.map(
        (hit) => hit.key[0],
      );
    const key = { branch: "main", documentId: first };
    router.setPlacement(first, "west");
    const old = await read.queryIndex(byLabel, { limit: 1, snapshot: true });
    for (const [epoch, destination] of [
      [1, "west"],
      [2, "east"],
    ] as const) {
      const prepared = await ownership.prepare(key, epoch, destination);
      const id = prepared.transition!.decision;
      for (let i = 0; i < 2; i++) {
        await ownership.advance(key, id);
        expect(await keys()).toEqual(["A", "B", "C"]);
      }
      for (let i = 0; i < 2; i++) {
        await ownership.advance(key, id);
        await expect(keys()).rejects.toMatchObject({
          code: "INDEX_UNAVAILABLE",
        });
      }
      await ownership.recover(key);
      expect(await keys()).toEqual(["A", "B", "C"]);
      expect((await read.queryIndex(revenue)).results[0].value.total).toBe(
        "120",
      );
      expect(
        (await local.read.queryIndex(byLabel)).results.map((hit) => hit.key[0]),
      ).toEqual(destination === "east" ? ["A", "C"] : ["C"]);
    }
    await expect(old.next!()).rejects.toMatchObject({
      code: "INDEX_CURSOR_STALE",
    });
  });
});
