import { ph } from "document-model";
import {
  HttpRouteService,
  MemoryWebhookStore,
  WebhookService,
} from "../src/http/index.js";
import { ExpressHttpAdapter } from "../src/graphql/gateway/adapter-http-express.js";
import { gql } from "graphql-tag";
import { beforeAll, afterAll, afterEach, describe, expect, it } from "vitest";
import { BaseSubgraph } from "../src/graphql/base-subgraph.js";
import { FastifyHttpAdapter } from "../src/graphql/gateway/adapter-http-fastify.js";
import type { SchemaBuilder } from "../src/graphql/subgraph-class/schema-builder.js";
import { Subgraph } from "../src/graphql/subgraph-class/subgraph.js";
import type { ScopedRouteHandle } from "../src/http/types.js";
import { startSubgraphHost, type SubgraphHost } from "./utils/subgraph-host.js";

const owner = "@test/routes";

function ordinary(name: string, value: string) {
  return class Ordinary extends Subgraph {
    static override readonly subgraphName = name;
    static override getSchema(schema: SchemaBuilder<Ordinary>) {
      return [
        schema.query(name, {
          type: ph.String({ required: true }),
          resolve: () => value,
        }),
      ];
    }
  };
}

function status(value: string, path = "status") {
  return class extends ordinary("alpha", value) {
    override onSetup() {
      this.http.get(path, () => new Response(value));
      return Promise.resolve();
    }
  };
}

async function expectAlpha(host: SubgraphHost, alpha: string) {
  for (const path of ["/graphql", "/graphql/alpha"])
    expect(await host.post(path, "{alpha}")).toEqual({ data: { alpha } });
}

async function expectRoute(
  host: SubgraphHost,
  name: string,
  value?: string,
  method = "GET",
) {
  const result = await fetch(host.origin + "/api/" + owner + "/" + name, {
    method,
  });
  const body = await result.text();
  if (value === undefined) expect(result.status).toBe(404);
  else expect(body).toBe(value);
}

it("only delivers webhooks to the active instance across failed and dropped edits", async () => {
  const httpAdapter = new ExpressHttpAdapter();
  httpAdapter.setupMiddleware({});
  const webhooks = new WebhookService({ store: new MemoryWebhookStore() });
  const httpRoutes = new HttpRouteService({ httpAdapter, webhooks });
  webhooks.attach(
    httpRoutes.hostScope("@powerhousedao/reactor-api", "/webhooks"),
  );
  const host = await startSubgraphHost({
    gateway: "stitching",
    httpAdapter,
    httpRoutes,
  });
  const urls = new Set<string>();
  const register = (name: string, value: string) => ({
    name,
    onRequest: () => ({ status: 200, body: value }),
  });
  const provider = (value: string, beforeReady?: () => Promise<void>) =>
    class extends ordinary("alpha", value) {
      override async onSetup() {
        const hook = await this.http.webhooks.register(
          register("changed", value),
        );
        urls.add((await hook.endpointFor("doc")).url);
        await beforeReady?.();
      }
    };
  const pending = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const post = async (path: string) => {
    const response = await fetch(host.origin + path, { method: "POST" });
    const body = await response.text();
    return response.ok ? body : response.status;
  };
  let updating: Promise<unknown> | undefined;
  try {
    const sibling = await httpRoutes
      .scopeFor(owner)
      .webhooks.register(register("independent", "processor"));
    const independent = (await sibling.endpointFor("doc")).url;
    await host.applyPackage(owner, [provider("first")]);
    const [url] = urls;
    expect(await post(url)).toBe("first");
    const invalid = provider("rejected", async () => {
      pending.resolve();
      await release.promise;
      throw new Error("rejected");
    });
    updating = host.applyPackage(owner, [invalid]);
    await pending.promise;
    expect(await post(url)).toBe("first");
    release.resolve();
    await updating;
    expect(await post(url)).toBe("first");
    await host.applyPackage(owner, [provider("second")]);
    expect(await post(url)).toBe("second");
    await host.applyPackage(owner, [ordinary("alpha", "removed")]);
    expect(await post(url)).toBe(503);
    expect(await post(independent)).toBe("processor");
    await host.applyPackage(owner, [provider("third")]);
    expect(urls.size).toBe(1);
    expect(await post(url)).toBe("third");
    await host.applyPackage(owner, []);
    expect(await post(url)).toBe(503);
    expect(await post(independent)).toBe(503);
  } finally {
    release.resolve();
    await updating;
    await host.close();
    webhooks.dispose();
  }
});

const hosts = (["apollo", "stitching", "mercurius"] as const).flatMap(
  (gateway) => ["Express", "Fastify"].map((adapter) => ({ gateway, adapter })),
);

describe.each(hosts)("$gateway / $adapter", ({ gateway, adapter }) => {
  let host: SubgraphHost;
  beforeAll(async () => {
    const httpAdapter =
      adapter === "Fastify" ? new FastifyHttpAdapter() : undefined;
    httpAdapter?.setupMiddleware({});
    host = await startSubgraphHost({ gateway, httpAdapter });
  });
  afterEach(() => host.applyPackage(owner, []));
  afterAll(() => host.close());

  it("shows a staged sibling only inside setup", async () => {
    const started = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    let seen: unknown;
    class Beta extends ordinary("beta", "mounted") {
      override async onSetup() {
        await Promise.resolve();
        seen = this.graphqlManager.getSubgraphByName("alpha");
        started.resolve();
        await resume.promise;
      }
    }
    try {
      await host.applyPackage(owner, [status("first")]);
      const first = host.manager.getSubgraphByName("alpha");
      const updating = host.applyPackage(owner, [status("second"), Beta]);
      await started.promise;
      expect(host.manager.getSubgraphByName("alpha")).toBe(first);
      await expectRoute(host, "status", "first");
      resume.resolve();
      await updating;
      expect(seen).toBe(host.manager.getSubgraphByName("alpha"));
      expect(seen).not.toBe(first);
      await expectAlpha(host, "second");
    } finally {
      resume.resolve();
    }
  });

  it.each(["setup", "route"])(
    "restores lookups against the accepted sibling after a %s failure",
    async (failure) => {
      let seen: unknown;
      class Observer extends ordinary("beta", "original") {
        override async onSetup() {
          await Promise.resolve();
          seen = this.graphqlManager.getSubgraphByName("alpha");
          this.http.get(
            "observe",
            () =>
              new Response(
                seen && seen === this.graphqlManager.getSubgraphByName("alpha")
                  ? "current"
                  : "disconnected",
              ),
          );
        }
      }
      class Refused extends ordinary("beta", "refused") {
        override onSetup() {
          if (failure === "setup") return Promise.reject(new Error("rejected"));
          this.http.get("status", () => new Response("duplicate"));
          return Promise.resolve();
        }
      }
      await host.applyPackage(owner, [status("first"), Observer]);
      const original = host.manager.getSubgraphByName("beta");
      const first = host.manager.getSubgraphByName("alpha");
      expect(seen).toBe(first);
      await host.applyPackage(owner, [status("second"), Refused]);
      await expectRoute(host, "status", "second");
      expect(host.manager.getSubgraphByName("beta")).toBe(original);
      expect(host.manager.getSubgraphByName("alpha")).not.toBe(first);
      await expectRoute(host, "observe", "current");
      expect(seen).toBe(host.manager.getSubgraphByName("alpha"));
    },
  );

  it("keeps a refused route mounted until its sibling settles and then restores its resource", async () => {
    const waiting = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    class Service extends ordinary("alpha", "active") {
      private available = false;
      private route?: ScopedRouteHandle;
      override onSetup() {
        this.available = true;
        this.route = this.http.get("status", () =>
          this.available
            ? new Response("ready")
            : new Response("reloading", { status: 503 }),
        );
        return Promise.resolve();
      }
      override onDisconnect() {
        this.available = false;
        this.route?.dispose();
        return Promise.resolve();
      }
    }
    class Refused extends ordinary("alpha", "refused") {
      override onSetup() {
        this.http.get("status", () => new Response("candidate"));
        return Promise.reject(new Error("setup failed"));
      }
    }
    class Sibling extends ordinary("beta", "accepted") {
      override async onSetup() {
        this.http.get("other", () => new Response("ready"));
        waiting.resolve();
        await resume.promise;
      }
    }
    await host.applyPackage(owner, [Service]);
    await expectRoute(host, "status", "ready");
    const updating = host.applyPackage(owner, [Refused, Sibling]);
    try {
      await Promise.race([waiting.promise, updating]);
      const response = await fetch(host.origin + "/api/" + owner + "/status");
      expect(response.status).toBe(503);
      expect(await response.text()).toBe("reloading");
      await expectRoute(host, "other");
    } finally {
      resume.resolve();
      await updating;
    }
    await expectRoute(host, "status", "ready");
    await expectRoute(host, "other", "ready");
    await expectAlpha(host, "active");
  });

  it("rolls back a setup that captured a rejected sibling", async () => {
    const holder = (message: string) =>
      class extends ordinary("holder", message) {
        override onSetup() {
          this.http.get("held", () => new Response(message));
          return Promise.resolve();
        }
      };
    class Dependent extends ordinary("beta", "abandoned") {
      override onSetup() {
        this.graphqlManager.getSubgraphByName("alpha");
        return Promise.resolve();
      }
    }
    await host.applyPackage(owner, [
      status("first"),
      ordinary("beta", "kept"),
      holder("old"),
    ]);
    await host.applyPackage(owner, [
      status("conflict", "held"),
      Dependent,
      holder("new"),
    ]);
    await expectRoute(host, "held", "new");
    await expectRoute(host, "status", "first");
    expect(await host.post("/graphql", "{alpha beta holder}")).toEqual({
      data: { alpha: "first", beta: "kept", holder: "new" },
    });
  });

  it("keeps the entire previous package on a duplicate name", async () => {
    await host.applyPackage(owner, [status("first"), ordinary("beta", "kept")]);
    const first = host.manager.getSubgraphByName("alpha");
    const beta = host.manager.getSubgraphByName("beta");
    await host.applyPackage(owner, [
      status("second", "one"),
      status("third", "two"),
    ]);
    expect(host.manager.getSubgraphByName("alpha")).toBe(first);
    expect(host.manager.getSubgraphByName("beta")).toBe(beta);
    await expectAlpha(host, "first");
    await expectRoute(host, "status", "first");
    await expectRoute(host, "one");
    await expectRoute(host, "two");
    await host.applyPackage(owner, [status("fourth")]);
    await expectAlpha(host, "fourth");
  });

  it.each(["typed", "legacy"])(
    "honors overlapping method lists on %s instances",
    async (kind) => {
      class Legacy extends BaseSubgraph {
        override name = "alpha";
        override typeDefs = gql`
          type Query {
            alpha: String
          }
        `;
        override resolvers = { Query: { alpha: () => "legacy" } };
      }
      const Base: typeof BaseSubgraph =
        kind === "typed" ? ordinary("alpha", "typed") : Legacy;
      let group: ScopedRouteHandle;
      let single: ScopedRouteHandle;
      class Mixed extends Base {
        override onSetup() {
          group = this.http.route({
            method: ["GET", "POST"],
            path: "s",
            handler: () => new Response("group"),
          });
          single = this.http.get("s", () => new Response("single"));
          return Promise.resolve();
        }
      }
      class Rejected extends Mixed {
        override async onSetup() {
          await super.onSetup();
          throw new Error("failed to start");
        }
      }
      await host.applyPackage(owner, [Mixed]);
      await host.applyPackage(owner, [Rejected]);
      await expectAlpha(host, kind);
      await expectRoute(host, "s", "single");
      await expectRoute(host, "s", "group", "POST");
      single!.dispose();
      await expectRoute(host, "s", "group");
      await host.applyPackage(owner, [Mixed]);
      group!.dispose();
      await expectRoute(host, "s", "single");
      await expectRoute(host, "s", undefined, "POST");
      await host.applyPackage(owner, [ordinary("alpha", "plain")]);
      await expectRoute(host, "s");
      await expectAlpha(host, "plain");
    },
  );

  it("stages field initializers and preserves them across failed construction and setup", async () => {
    const field = (version: string) =>
      class extends ordinary("alpha", version) {
        readonly status = this.http.get("status", () => new Response(version));
      };
    class Broken extends field("failed") {
      readonly fault = (() => {
        throw new Error("after route");
      })();
    }
    class FailedSetup extends field("rejected") {
      override onSetup() {
        return Promise.reject(new Error("rejected"));
      }
    }
    await host.applyPackage(owner, [field("first")]);
    await host.applyPackage(owner, [field("second")]);
    for (const edit of [Broken, FailedSetup]) {
      await host.applyPackage(owner, [edit]);
      await expectAlpha(host, "second");
      await expectRoute(host, "status", "second");
    }
    await host.applyPackage(owner, [ordinary("alpha", "plain")]);
    await expectRoute(host, "status");
  });

  it("owns deferred registrations and fences callbacks after replacement and unload", async () => {
    const callbacks: Array<() => void> = [];
    const deferred = (version: string) =>
      class extends ordinary("alpha", version) {
        override onSetup() {
          callbacks.push(() =>
            this.http.get("late", () => new Response(version)),
          );
          return Promise.resolve();
        }
        override onDisconnect() {
          this.http.get("disconnect", () => new Response(version));
          return Promise.resolve();
        }
      };
    await host.applyPackage(owner, [deferred("first")]);
    callbacks[0]();
    await expectRoute(host, "late", "first");
    await host.applyPackage(owner, [deferred("second")]);
    await expectRoute(host, "late");
    callbacks[0]();
    await expectRoute(host, "late");
    callbacks[1]();
    await expectRoute(host, "late", "second");
    await expectRoute(host, "disconnect");
    await host.applyPackage(owner, []);
    callbacks[1]();
    await expectRoute(host, "late");
    await expectRoute(host, "disconnect");
  });

  it("renews detached setup routes after rollback and ignores work from disconnected hooks", async () => {
    function delay(action: () => void) {
      const gate = Promise.withResolvers<void>();
      const done = gate.promise.then(action);
      return () => {
        gate.resolve();
        return done;
      };
    }
    const activate: Array<() => Promise<void>> = [];
    const stale: Array<() => Promise<void>> = [];
    class Deferred extends ordinary("alpha", "ready") {
      override onSetup() {
        const value = String(activate.length);
        activate.push(
          delay(() => {
            this.http.get("later", () => new Response(value));
          }),
        );
        stale.push(
          delay(() => {
            this.http.get("obsolete", () => new Response(value));
          }),
        );
        return Promise.resolve();
      }
      override onDisconnect() {
        stale.push(
          delay(() => {
            this.http.get("disconnected", () => new Response("old"));
          }),
        );
        return Promise.resolve();
      }
    }
    class Broken extends ordinary("alpha", "aborted") {
      override onSetup() {
        return Promise.reject(new Error("aborted"));
      }
    }
    await host.applyPackage(owner, [Deferred]);
    await activate[0]();
    await host.applyPackage(owner, [Broken]);
    await expectRoute(host, "later", "0");
    await stale[0]();
    await stale[1]();
    await expectRoute(host, "obsolete");
    await expectRoute(host, "disconnected");
    await activate[1]();
    await expectRoute(host, "later", "1");
  });

  it("fences every sibling before starting an asynchronous package teardown", async () => {
    const started = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    let register!: () => void;
    class Slow extends ordinary("slow", "slow") {
      override onDisconnect() {
        started.resolve();
        return resume.promise;
      }
    }
    class Late extends ordinary("late", "late") {
      override onSetup() {
        register = () => this.http.get("late", () => new Response("obsolete"));
        return Promise.resolve();
      }
    }
    await host.applyPackage(owner, [Slow, Late]);
    const removing = host.applyPackage(owner, []);
    try {
      await started.promise;
      register();
      await expectRoute(host, "late");
    } finally {
      resume.resolve();
      await removing;
    }
  });
  it("owns routes disposed and re-registered at runtime", async () => {
    let replace!: () => void;
    class Runtime extends ordinary("alpha", "first") {
      override onSetup() {
        const first = this.http.get("status", () => new Response("first"));
        replace = () => {
          first.dispose();
          this.http.get("status", () => new Response("runtime"));
        };
        return Promise.resolve();
      }
    }
    await host.applyPackage(owner, [Runtime]);
    replace();
    await expectRoute(host, "status", "runtime");
    await host.applyPackage(owner, [status("second")]);
    await expectAlpha(host, "second");
    await expectRoute(host, "status", "second");
    replace();
    await expectRoute(host, "status", "second");
  });
});
