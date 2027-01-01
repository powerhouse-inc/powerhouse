import { ApolloServer } from "@apollo/server";
import { ReactorBuilder, ReactorClientBuilder } from "@powerhousedao/reactor";
import { driveDocumentModelModule } from "@powerhousedao/shared/document-drive";
import { testSigner } from "@powerhousedao/shared/testing";
import { defineDocumentModel, materialize, ph } from "document-model";
import { assert, expect, it, vi } from "vitest";
import type { IndexRoutesConfig } from "../src/api-config.js";
import type {
  SchemaBuilder,
  SubgraphSchemaEntry,
} from "../src/graphql/subgraph-class/schema-builder.js";
import { Subgraph } from "../src/graphql/subgraph-class/subgraph.js";
import { getUniqueDocumentModels } from "../src/packages/package-manager.js";
import { readWhenBuilt, startSubgraphHost } from "./utils/subgraph-host.js";

const invoice = defineDocumentModel({
  name: "Invoice",
  id: "test/invoice",
  description: "",
  extension: "inv",
  version: 1,
  author: { name: "Test" },
  scopes: {
    global: {
      schema: ph.object("InvoiceState", {
        fields: {
          risk: ph.String({ required: true }),
          note: ph.String({ required: true }),
        },
      }),
      initialValue: { risk: "LOW", note: "n" },
    },
  },
});
const original = materialize(
  invoice.version({
    modules: [],
    indexes: ({ doc, index }) => ({ main: index(doc.state.global.risk) }),
  }),
);
const changed = materialize(
  invoice.version({
    modules: [],
    indexes: ({ doc, index }) => ({ main: index(doc.state.global.note) }),
  }),
);
const extended = materialize(
  invoice.version({
    modules: [],
    indexes: ({ doc, index }) => ({
      main: index(doc.state.global.risk),
      extra: index(doc.state.global.note),
    }),
  }),
);

const amended = materialize(
  invoice.version({
    modules: [],
    indexes: ({ doc, index }) => ({
      main: index(doc.state.global.risk),
      extra: index(doc.state.global.risk),
    }),
  }),
);

function publication(
  model: typeof original | typeof changed | typeof extended | typeof amended,
  Base = Subgraph,
  greeting?: string | (() => Promise<string>),
  keyName = "value",
) {
  return class Risk extends Base {
    static override readonly subgraphName = "risk";
    static override getSchema(
      schema: SchemaBuilder<Risk>,
    ): readonly SubgraphSchemaEntry<Risk>[] {
      return [
        schema.query("heartbeat", {
          type: ph.String({ required: true }),
          resolve: () => "up",
        }),
        ...(greeting
          ? [
              schema.query("greet", {
                type: ph.String({ required: true }),
                resolve:
                  typeof greeting === "function" ? greeting : () => greeting,
              }),
            ]
          : []),
        ...schema.indexQueries("risk", {
          typeName: "RiskQueries",
          fields: {
            main: { index: model.indexes.main, keyNames: [keyName] },
            ...("extra" in model.indexes
              ? { extra: { index: model.indexes.extra, keyNames: ["value"] } }
              : {}),
          },
        }),
      ];
    }
  };
}

const managed = "{risk{main(consistency:COMPLETE){results{documentId}}}}";
const approved = { data: { risk: { main: { results: [] } } } };
const denied = { errors: [{ extensions: { code: "INDEX_DENIED" } }] };
const building = {
  errors: [
    {
      extensions: {
        code: "INDEX_BUILDING",
        repair: "retryRead",
        retryable: true,
      },
    },
  ],
};
const paths = ["/graphql/risk", "/graphql"];
const owner = "@test/invoice";

async function boot(
  gateway: "apollo" | "stitching" | "mercurius",
  approve = true,
  two = false,
  admit?: IndexRoutesConfig["admit"],
) {
  const initial = two ? extended : original;
  const module = await new ReactorClientBuilder()
    .withSigner(await testSigner())
    .withReactorBuilder(
      new ReactorBuilder()
        .withDocumentModelSources([driveDocumentModelModule, initial])
        .withIndexPolicy({ tenant: "test", revision: "1" }),
    )
    .buildModule();
  const registry = module.reactorModule?.documentModelRegistry;
  assert(registry);
  const host = await startSubgraphHost({
    readClient: module.client.read,
    gateway,
    indexes: {
      admit,
      routes: approve
        ? [
            {
              kind: "graphql",
              fields: two
                ? [
                    ["risk", "RiskQueries.main"],
                    ["risk", "RiskQueries.extra"],
                  ]
                : [["risk", "RiskQueries.main"]],
            },
            { kind: "tool", plans: [["test/invoice", 1, "main"]] },
          ]
        : [],
    },
  });
  const close = async () => {
    try {
      await host.close();
    } finally {
      await module.reactorModule?.shutdown();
    }
  };
  try {
    await host.applyPackage(owner, [publication(initial)]);
    host.manager.validateIndexRoutes();
  } catch (error) {
    await close();
    throw error;
  }
  const install = async (model: Parameters<typeof publication>[0]) => {
    registry.unregisterModules("test/invoice");
    registry.registerModules(...getUniqueDocumentModels([model]));
    await host.manager.regenerateDocumentModelSubgraphs();
    await host.manager.updateRouter(true);
  };
  const expectApproved = async (path: string) => {
    const response = await readWhenBuilt(() => host.post(path, managed));
    expect(response).toEqual(approved);
  };
  const create = async () => {
    const write = await module.client.write.create(
      original.utils.createDocument(),
    );
    await write.readable;
    return (await write.document()).header.id;
  };
  return { ...host, install, close, expectApproved, create };
}

it.each(["apollo", "stitching", "mercurius"] as const)(
  "%s preserves unchanged fields and limits discovery to the composed schema on a compatible replacement",
  async (gateway) => {
    const host = await boot(gateway);
    const ping = () => host.post("/graphql", "{hostPing}");
    const pingResult = { data: { hostPing: "pong" } };
    const retry = Promise.withResolvers<void>();
    const originalUpdate = host.gatewayAdapter.updateSupergraph.bind(
      host.gatewayAdapter,
    );
    const compose = vi.spyOn(host.gatewayAdapter, "updateSupergraph");
    try {
      await host.expectApproved("/graphql");
      await host.manager.applyPackageSubgraphs(
        new Map([[owner, [publication(original, Subgraph, "hello")]]]),
        "graphql",
        false,
      );
      expect(await ping()).toEqual(pingResult);
      const intro = "{ __schema { queryType {name} } }";
      const available = async () => {
        for (const path of paths) {
          expect(await host.post(path, "{heartbeat}")).toEqual({
            data: { heartbeat: "up" },
          });
          await host.expectApproved(path);
          expect(
            await host.post(
              path,
              "query Read { ...Bill } fragment Bill on Query { r:risk{main{results{documentId}}} }",
            ),
          ).toEqual({ data: { r: { main: { results: [] } } } });
        }
      };
      await available();
      expect(await host.post("/graphql", intro)).toMatchObject(building);
      compose
        .mockRejectedValueOnce(new Error("transient composition failure"))
        .mockImplementationOnce(async () => {
          await retry.promise;
          return originalUpdate();
        });
      await host.manager.updateRouter(true);
      expect(await ping()).toEqual(pingResult);
      await available();
      expect(await host.post("/graphql", intro)).toMatchObject(building);
      retry.resolve();
      await vi.waitFor(
        async () => {
          expect(await host.post("/graphql", "{greet}")).toEqual({
            data: { greet: "hello" },
          });
        },
        { timeout: 10000, interval: 100 },
      );
      await available();
      expect(compose).toHaveBeenCalledTimes(2);
    } finally {
      retry.resolve();
      await host.close();
    }
  },
);

it.each(["apollo", "stitching", "mercurius"] as const)(
  "%s keeps a mounted publication on a malformed save and removes it on deliberate removal",
  async (gateway) => {
    const host = await boot(gateway);
    const Good = publication(original, Subgraph, "good");
    class Broken extends Good {
      static override getSchema(): never {
        throw new Error("broken helper");
      }
    }
    class Duplicate extends Good {
      static override getSchema(builder: SchemaBuilder<Duplicate>) {
        const fields = super.getSchema(builder);
        return [...fields, fields[0]];
      }
    }
    const cleanup = vi.fn();
    class FailedSetup extends Good {
      override onDisconnect() {
        cleanup();
        return Promise.resolve();
      }
      override async onSetup() {
        await Promise.resolve();
        throw new Error("broken setup");
      }
    }
    try {
      await host.applyPackage(owner, [Good]);
      const last = host.manager.getSubgraphByName("risk");
      for (const candidate of [Broken, Duplicate, FailedSetup]) {
        await host.applyPackage(owner, [candidate]);
        expect(
          host.manager.getSubgraphByName("risk") === last,
          candidate.name,
        ).toBe(true);
        for (const path of paths) {
          await host.expectApproved(path);
          expect(await host.post(path, "{greet}")).toEqual({
            data: { greet: "good" },
          });
        }
      }
      expect(cleanup).toHaveBeenCalledOnce();
      await host.applyPackage(owner, [
        publication(original, Subgraph, "fixed"),
      ]);
      expect(await host.post("/graphql", "{greet}")).toEqual({
        data: { greet: "fixed" },
      });
      await host.manager.applyPackageSubgraphs(
        new Map([[owner, []]]),
        "graphql",
        false,
      );
      expect(host.manager.getSubgraphByName("risk")).toBeUndefined();
      await host.applyPackage(owner, [Good]);
      await host.applyPackage(owner, [Broken]);
      await host.applyPackage(owner, []);
      expect(host.manager.getSubgraphByName("risk")).toBeUndefined();
    } finally {
      await host.close();
    }
  },
);

it.each(["apollo", "stitching", "mercurius"] as const)(
  "%s publishes ordinary changes alongside an installed plan that needs approval",
  async (gateway) => {
    const host = await boot(gateway, true, true);
    const extra = "{risk{extra(consistency:COMPLETE){results{documentId}}}}";
    try {
      await host.install(amended);
      for (const greeting of ["ready", "newer"]) {
        await host.applyPackage(owner, [
          publication(amended, Subgraph, greeting),
        ]);
        for (const path of paths) {
          expect(await host.post(path, "{greet}")).toEqual({
            data: { greet: greeting },
          });
          await host.expectApproved(path);
          expect(await host.post(path, extra)).toMatchObject(denied);
          expect(
            await host.post(path, '{__type(name:"RiskQueries"){fields{name}}}'),
          ).toEqual({
            data: { __type: { fields: [{ name: "main" }] } },
          });
        }
      }
      await host.install(extended);
      await host.applyPackage(owner, [
        publication(extended, Subgraph, "restored"),
      ]);
      expect(await readWhenBuilt(() => host.post("/graphql", extra))).toEqual({
        data: { risk: { extra: { results: [] } } },
      });
      expect(await host.post("/graphql", "{greet}")).toEqual({
        data: { greet: "restored" },
      });
    } finally {
      await host.close();
    }
  },
);

it.each(["apollo", "stitching", "mercurius"] as const)(
  "%s suspends the changed coordinate alone and restores it on exact rollback",
  async (gateway) => {
    const host = await boot(gateway, true, true);
    const extra = "{risk{extra(consistency:COMPLETE){results{documentId}}}}";
    const check = async (blocked: boolean) => {
      for (const path of paths) {
        await host.expectApproved(path);
        expect(await host.post(path, "{heartbeat}")).toEqual({
          data: { heartbeat: "up" },
        });
        expect(await readWhenBuilt(() => host.post(path, extra))).toMatchObject(
          blocked ? denied : { data: { risk: { extra: { results: [] } } } },
        );
        const visible = await host.post(
          path,
          '{__type(name:"RiskQueries"){fields{name}}}',
        );
        expect(visible.data).toEqual({
          __type: {
            fields: blocked
              ? [{ name: "main" }]
              : expect.arrayContaining([{ name: "main" }, { name: "extra" }]),
          },
        });
      }
    };
    try {
      await check(false);
      await host.install(amended);
      await check(true);
      const log = vi
        .mocked(host.logger.error)
        .mock.calls.flat()
        .map(String)
        .join(" ");
      expect(log).toContain("RiskQueries.extra");
      expect(log).not.toContain("RiskQueries.main");
      await host.applyPackage(owner, [publication(amended)]);
      await check(true);
      await host.install(extended);
      await check(true);
      await host.applyPackage(owner, [publication(extended)]);
      await check(false);
    } finally {
      await host.close();
    }
  },
);

it.each(["apollo", "stitching", "mercurius"] as const)(
  "%s keeps the last good mount during preparation and finishes admitted reads across a swap",
  async (gateway) => {
    const holdRead = Promise.withResolvers<void>();
    let waiting = 0;
    let hold = false;
    const host = await boot(gateway, true, false, async () => {
      if (hold) {
        waiting++;
        await holdRead.promise;
      }
      return true;
    });
    const build = host.gatewayAdapter.createHandler.bind(host.gatewayAdapter);
    const handler = vi.spyOn(host.gatewayAdapter, "createHandler");
    const ready = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const reload = async (greeting: string) =>
      host.manager.applyPackageSubgraphs(
        new Map([[owner, [publication(original, Subgraph, greeting)]]]),
        "graphql",
        false,
      );
    let pending: Promise<void> | undefined;
    try {
      await host.expectApproved("/graphql");
      const old = host.manager.getSubgraphByName("risk");
      handler.mockRejectedValueOnce(new Error("failed to start handler"));
      await reload("one");
      expect(host.manager.getSubgraphByName("risk")).toBe(old);
      for (const path of paths) await host.expectApproved(path);
      handler.mockImplementationOnce(async (...args) => {
        ready.resolve();
        await release.promise;
        return build(...args);
      });
      pending = reload("two");
      await ready.promise;
      for (const path of paths) {
        expect(await host.post(path, "{heartbeat}")).toEqual({
          data: { heartbeat: "up" },
        });
        await host.expectApproved(path);
      }
      hold = true;
      const reads = paths.map((path) => host.post(path, managed));
      await vi.waitFor(() => expect(waiting).toBe(paths.length));
      hold = false;
      release.resolve();
      await pending;
      expect(host.manager.getSubgraphByName("risk")).not.toBe(old);
      await host.manager.updateRouter(true);
      holdRead.resolve();
      for (const read of reads) expect(await read).toEqual(approved);
      for (const path of paths)
        expect(await host.post(path, "{greet}")).toEqual({
          data: { greet: "two" },
        });
      // A same-schema edit can still change an ordinary resolver.
      await reload("three");
      await host.manager.updateRouter(true);
      for (const path of paths)
        expect(await host.post(path, "{greet}")).toEqual({
          data: { greet: "three" },
        });
    } finally {
      holdRead.resolve();
      release.resolve();
      await pending;
      await host.close();
    }
  },
);

it.each(["apollo", "stitching", "mercurius"] as const)(
  "%s drains a live federated read after serving a new schema",
  async (gateway) => {
    const host = await boot(gateway);
    const started = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<string>();
    try {
      await host.applyPackage(owner, [
        publication(original, Subgraph, () => {
          started.resolve();
          return finish.promise;
        }),
      ]);
      await host.expectApproved("/graphql");
      const read = host.post(
        "/graphql",
        "{ greet risk { main { results { documentId } } } }",
      );
      await started.promise;
      await host.applyPackage(owner, [publication(original)]);
      await host.expectApproved("/graphql");
      finish.resolve("hello");
      expect(await read).toEqual({
        data: { greet: "hello", ...approved.data },
      });
    } finally {
      finish.resolve("hello");
      await host.close();
    }
  },
);

it.each(["apollo", "stitching", "mercurius"] as const)(
  "%s resumes a signed-write snapshot across an unrelated package edit",
  async (gateway) => {
    const host = await boot(gateway);
    const page =
      "query Page($after:String){risk{main(consistency:COMPLETE,limit:1,snapshot:true,cursor:$after){results{documentId} nextCursor}}}";
    try {
      await host.expectApproved("/graphql");
      const ids = [await host.create(), await host.create()].sort();
      const first = await host.post("/graphql", page);
      expect(first).toMatchObject({
        data: {
          risk: {
            main: {
              results: [{ documentId: ids[0] }],
              nextCursor: expect.any(String),
            },
          },
        },
      });
      const after = (first.data as { risk: { main: { nextCursor: string } } })
        .risk.main.nextCursor;
      await host.applyPackage(owner, [
        publication(original, Subgraph, "hello"),
      ]);
      expect(await host.post("/graphql/risk", page, { after })).toEqual({
        data: {
          risk: {
            main: { results: [{ documentId: ids[1] }], nextCursor: null },
          },
        },
      });
    } finally {
      await host.close();
    }
  },
);

it.each(["apollo", "stitching"] as const)(
  "%s releases replaced servers between edits, including overlapping router builds",
  async (gateway) => {
    const start = vi.spyOn(ApolloServer.prototype, "start");
    const stop = vi.spyOn(ApolloServer.prototype, "stop");
    const live = () => start.mock.calls.length - stop.mock.calls.length;
    const host = await boot(gateway);
    try {
      const count = live();
      expect(count).toBeGreaterThan(1);
      for (let i = 0; i < 6; i++) {
        await host.manager.applyPackageSubgraphs(
          new Map([[owner, [publication(original, Subgraph, String(i))]]]),
          "graphql",
          false,
        );
        await Promise.all([
          host.manager.updateRouter(true),
          host.manager.updateRouter(true),
        ]);
        await host.expectApproved("/graphql");
        await vi.waitFor(() => expect(live()).toBe(count));
      }
    } finally {
      await host.close();
      start.mockRestore();
      stop.mockRestore();
    }
  },
);

it.each(["models", "subgraphs"])(
  "binds a new field with %s arriving first, even with generated model subgraphs off",
  async (first) => {
    const host = await boot("stitching", false);
    const next = publication(extended);
    try {
      if (first === "models") await host.install(extended);
      await host.applyPackage(owner, [next]);
      if (first === "subgraphs") {
        expect(host.manager.getSubgraphByName("risk")).not.toBeInstanceOf(next);
        expect(await host.post("/graphql", "{heartbeat}")).toEqual({
          data: { heartbeat: "up" },
        });
        await host.install(extended);
      }
      expect(host.manager.getSubgraphByName("risk")).toBeInstanceOf(next);
      for (const path of paths) {
        expect(await host.post(path, "{heartbeat}")).toEqual({
          data: { heartbeat: "up" },
        });
        expect(await host.post(path, managed)).toMatchObject(denied);
      }
    } finally {
      await host.close();
    }
  },
);

it("suspends an edited approval, preserves ordinary fields and permits the exact original again", async () => {
  const host = await boot("stitching");
  const checkSuspended = async () => {
    for (const path of paths) {
      expect(await host.post(path, managed)).toMatchObject(denied);
      expect(await host.post(path, "{heartbeat}")).toEqual({
        data: { heartbeat: "up" },
      });
    }
  };
  try {
    await host.expectApproved("/graphql");
    await host.install(changed);
    await checkSuspended();
    expect(
      vi.mocked(host.logger.error).mock.calls.flat().map(String).join(" "),
    ).toContain("restart the host");
    const warnings = () =>
      vi.mocked(host.logger.warn).mock.calls.flat().map(String).join(" ");
    expect(warnings()).toMatch(/tool.*test\/invoice.*restart the host/);
    expect(warnings()).not.toContain(changed.indexes.main.planDigest);
    vi.mocked(host.logger.warn).mockClear();
    await host.applyPackage(owner, [publication(changed)]);
    await checkSuspended();
    await host.install(original);
    expect(warnings()).not.toContain("restart the host");
    await checkSuspended();
    await host.applyPackage(owner, [publication(original)]);
    for (const path of paths) await host.expectApproved(path);
  } finally {
    await host.close();
  }
});

it("executes a publication loaded with its own copy of Reactor through the host reader", async () => {
  const host = await boot("apollo");
  try {
    vi.resetModules();
    const { Subgraph: PackageBase } =
      await import("../src/graphql/subgraph-class/subgraph.js");
    const local = await import("@powerhousedao/reactor");
    expect(PackageBase).not.toBe(Subgraph);
    expect(local.ReactorBuilder).not.toBe(ReactorBuilder);
    await host.applyPackage(owner, [publication(original, PackageBase)]);
    await host.manager.updateRouter(true);
    for (const path of paths) await host.expectApproved(path);
  } finally {
    await host.close();
  }
});

it.each(["apollo", "stitching", "mercurius"] as const)(
  "%s transfers the HTTP route and exclusive setup resource with a managed publication",
  async (gateway) => {
    const host = await boot(gateway);
    const history: string[] = [];
    let held: string | undefined;
    let stale: { dispose(): void } | undefined;
    const started = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const routed = (name: string, fail = false) =>
      class extends publication(original, Subgraph, name) {
        private route?: { dispose(): void };
        override async onSetup() {
          history.push("setup " + name);
          if (held) throw new Error("Resource still held by " + held);
          held = name;
          this.route = this.http.get("status", () => Response.json({ name }));
          if (!stale) stale = this.route;
          if (name === "next") {
            started.resolve();
            await resume.promise;
          }
          if (fail) throw new Error("Invalid replacement");
        }
        override onDisconnect() {
          history.push("disconnect " + name);
          if (held === name) held = undefined;
          this.route?.dispose();
          return Promise.resolve();
        }
      };
    const check = async (name: string) => {
      const status = await fetch(host.origin + "/api/" + owner + "/status");
      expect(status.status).toBe(200);
      expect(await status.json()).toEqual({ name });
      for (const path of paths) {
        await host.expectApproved(path);
        expect(await host.post(path, "{greet}")).toEqual({
          data: { greet: name },
        });
      }
    };
    let update: Promise<void> | undefined;
    try {
      await host.applyPackage(owner, [routed("first")]);
      await check("first");
      await host.applyPackage(owner, [routed("broken", true)]);
      await check("first");
      expect(history).toEqual([
        "setup first",
        "disconnect first",
        "setup broken",
        "disconnect broken",
        "setup first",
      ]);
      update = host.applyPackage(owner, [routed("next")]);
      await Promise.race([started.promise, update]);
      await check("first");
      resume.resolve();
      await update;
      stale?.dispose();
      await check("next");
      await host.applyPackage(owner, [routed("last")]);
      await check("last");
      await host.applyPackage(owner, []);
      expect(held).toBeUndefined();
      expect(
        (await fetch(host.origin + "/api/" + owner + "/status")).status,
      ).toBe(404);
    } finally {
      resume.resolve();
      await update;
      await host.close();
    }
  },
);

it.each(["apollo", "stitching", "mercurius"] as const)(
  "%s keeps the approved coordinate after failed setup and failed handler preparation",
  async (gateway) => {
    const host = await boot(gateway);
    const Edited = publication(original, Subgraph, "changed", "otherKey");
    class Broken extends Edited {
      override onSetup() {
        return Promise.reject(new Error("setup failed"));
      }
    }
    try {
      await host.applyPackage(owner, [Broken]);
      for (const path of paths) await host.expectApproved(path);
      vi.spyOn(host.gatewayAdapter, "createHandler").mockRejectedValueOnce(
        new Error("prepare failed"),
      );
      await host.applyPackage(owner, [Edited]);
      for (const path of paths) await host.expectApproved(path);
      await host.applyPackage(owner, [Edited]);
      for (const path of paths)
        expect(await host.post(path, managed)).toMatchObject(denied);
      await host.applyPackage(owner, [publication(original)]);
      for (const path of paths) await host.expectApproved(path);
    } finally {
      await host.close();
    }
  },
);

it.each(["apollo", "stitching", "mercurius"] as const)(
  "%s applies ordinary edits when one routed field is removed and pins its old approval",
  async (gateway) => {
    const host = await boot(gateway, true, true);
    try {
      await host.applyPackage(owner, [
        publication(original, Subgraph, "reduced"),
      ]);
      for (const path of paths) {
        expect(await host.post(path, "{greet}")).toEqual({
          data: { greet: "reduced" },
        });
        await host.expectApproved(path);
        expect(
          await host.post(path, '{__type(name:"RiskQueries"){fields{name}}}'),
        ).toEqual({ data: { __type: { fields: [{ name: "main" }] } } });
      }
      await host.applyPackage(owner, [
        publication(extended, Subgraph, "restored"),
      ]);
      for (const path of paths)
        expect(
          await readWhenBuilt(() =>
            host.post(
              path,
              "{risk{extra(consistency:COMPLETE){results{documentId}}}}",
            ),
          ),
        ).toEqual({ data: { risk: { extra: { results: [] } } } });
    } finally {
      await host.close();
    }
  },
);

it.each(["apollo", "stitching", "mercurius"] as const)(
  "%s keeps a named typed subgraph without indexes on a failed save until deliberate removal",
  async (gateway) => {
    const host = await boot(gateway);
    class Ordinary extends Subgraph {
      static override readonly subgraphName = "notes";
      static override getSchema(schema: SchemaBuilder<Ordinary>) {
        return [
          schema.query("note", {
            type: ph.String({ required: true }),
            resolve: () => "ready",
          }),
        ];
      }
    }
    class Broken extends Ordinary {
      static override getSchema(): never {
        throw new Error("bad edit");
      }
    }
    class BadSetup extends Ordinary {
      override onSetup() {
        return Promise.reject(new Error("bad setup"));
      }
    }
    try {
      const Risk = publication(original);
      await host.applyPackage(owner, [Risk, Ordinary]);
      const last = host.manager.getSubgraphByName("notes");
      expect(last).toBeDefined();
      for (const replacement of [Broken, BadSetup]) {
        await host.applyPackage(owner, [Risk, replacement]);
        expect(host.manager.getSubgraphByName("notes") === last).toBe(true);
        expect(await host.post("/graphql", "{note}")).toEqual({
          data: { note: "ready" },
        });
      }
      await host.applyPackage(owner, [Risk]);
      expect(host.manager.getSubgraphByName("notes")).toBeUndefined();
    } finally {
      await host.close();
    }
  },
);

it("releases a partial initial setup and the last mounted package hook on shutdown", async () => {
  const host = await boot("stitching");
  const log: string[] = [];
  class Status extends publication(original, Subgraph, "ready") {
    private route?: { dispose(): void };
    override onSetup() {
      this.route = this.http.get("holder", () => Response.json("ok"));
      log.push("open");
      return Promise.resolve();
    }
    override onDisconnect() {
      this.route?.dispose();
      log.push("close");
      return Promise.resolve();
    }
  }
  class Partial extends Status {
    override async onSetup() {
      await super.onSetup();
      throw new Error("setup did not finish");
    }
  }
  try {
    await host.applyPackage(owner, []);
    await host.applyPackage(owner, [Partial]);
    expect(log).toEqual(["open", "close"]);
    await host.applyPackage(owner, [Status]);
    expect(
      (await fetch(host.origin + "/api/" + owner + "/holder")).status,
    ).toBe(200);
  } finally {
    await host.close();
  }
  expect(log).toEqual(["open", "close", "open", "close"]);
});

it("unmounts a disconnected instance when its exclusive resource cannot be restored", async () => {
  const host = await boot("stitching");
  let restored = false;
  class Old extends publication(original, Subgraph, "old") {
    private opened = false;
    private route?: { dispose(): void };
    override onSetup() {
      this.route = this.http.get("exclusive", () => Response.json("ready"));
      if (this.opened) {
        restored = true;
        return Promise.reject(new Error("registration cannot be restored"));
      }
      this.opened = true;
      return Promise.resolve();
    }
    override onDisconnect() {
      this.route?.dispose();
      return Promise.resolve();
    }
  }
  class Broken extends publication(original, Subgraph, "broken") {
    override onSetup() {
      return Promise.reject(new Error("bad save"));
    }
  }
  try {
    await host.applyPackage(owner, [Old]);
    await host.applyPackage(owner, [Broken]);
    expect(restored).toBe(true);
    expect(host.manager.getSubgraphByName("risk") === undefined).toBe(true);
    expect(
      (await fetch(host.origin + "/api/" + owner + "/exclusive")).status,
    ).toBe(404);
    await host.applyPackage(owner, [
      publication(original, Subgraph, "recovered"),
    ]);
    await host.expectApproved("/graphql");
  } finally {
    await host.close();
  }
});

function ordinary(name: string, field: string, value: string) {
  return class Ordinary extends Subgraph {
    static override readonly subgraphName = name;
    static override getSchema(schema: SchemaBuilder<Ordinary>) {
      return [
        schema.query(field, {
          type: ph.String({ required: true }),
          resolve: () => value,
        }),
      ];
    }
  };
}

it.each(["apollo", "stitching", "mercurius"] as const)(
  "%s owns routes registered during setup even without explicit disposal",
  async (gateway) => {
    const host = await boot(gateway);
    const route = () => fetch(host.origin + "/api/" + owner + "/status");
    const routed = (greeting: string, fail = false) =>
      class extends publication(original, Subgraph, greeting) {
        override async onSetup() {
          await Promise.resolve();
          this.http.get("status", () => new Response(greeting));
          if (fail) throw new Error("invalid setup");
        }
      };
    const check = async (greeting: string) => {
      expect(await (await route()).text()).toBe(greeting);
      for (const path of paths) {
        expect(await host.post(path, "{greet}")).toEqual({
          data: { greet: greeting },
        });
        await host.expectApproved(path);
      }
    };
    try {
      await host.applyPackage(owner, []);
      await host.applyPackage(owner, [routed("first")]);
      await check("first");
      await host.applyPackage(owner, [routed("bad", true)]);
      await check("first");
      await host.applyPackage(owner, [routed("next")]);
      await check("next");
      await host.applyPackage(owner, [publication(original)]);
      expect((await route()).status).toBe(404);
      await host.applyPackage(owner, [routed("last")]);
      await check("last");
      await host.manager.prunePackageSubgraphs(owner, new Set());
      expect((await route()).status).toBe(404);
      await host.applyPackage(owner, [routed("partial", true)]);
      expect((await route()).status).toBe(404);
    } finally {
      await host.close();
    }
  },
);

it.each(["apollo", "stitching", "mercurius"] as const)(
  "%s distinguishes approved pending reads from denied fields before composition",
  async (gateway) => {
    let allowed = true;
    const host = await boot(gateway, true, false, () =>
      Promise.resolve(allowed),
    );
    try {
      await host.applyPackage(owner, [ordinary("risk", "greet", "plain")]);
      await host.manager.applyPackageSubgraphs(
        new Map([[owner, [publication(original)]]]),
        "graphql",
        false,
      );
      await host.expectApproved("/graphql/risk");
      const post = (query: string) => host.post("/graphql", query);
      expect(await post("{hostPing}")).toEqual({ data: { hostPing: "pong" } });
      expect(await post(managed)).toMatchObject(building);
      expect(
        await post(
          "query Q { hostPing ...X } fragment X on Query { r:risk{...Y} } fragment Y on RiskQueries { m:main{results{documentId}} }",
        ),
      ).toMatchObject(building);
      for (const query of [
        "{risk{extra{results{documentId}}}}",
        "{risk{main{results{documentId}} hidden:extra{results{documentId}}}}",
        "query Q { risk{...X} } fragment X on RiskQueries { gone{results{documentId}} }",
        "{risk{main{results{gone}}}}",
        "{gone risk{main{results{documentId}}}}",
      ]) {
        expect(await post(query), query).toMatchObject(denied);
      }
      allowed = false;
      expect(await post(managed)).toMatchObject(denied);
      allowed = true;
      await host.manager.updateRouter(true);
      await host.expectApproved("/graphql");
    } finally {
      await host.close();
    }
  },
);

it.each(["apollo", "stitching", "mercurius"] as const)(
  "%s checks the approved identity of each pending sibling",
  async (gateway) => {
    const host = await boot(gateway, true, true);
    const extra = "{risk{extra{results{documentId}}}}";
    const stage = (model: typeof amended | typeof extended) =>
      host.manager.applyPackageSubgraphs(
        new Map([[owner, [publication(model)]]]),
        "graphql",
        false,
      );
    try {
      await host.applyPackage(owner, [publication(original)]);
      await stage(extended);
      await host.expectApproved("/graphql");
      expect(await host.post("/graphql", extra)).toMatchObject(building);
      await host.manager.updateRouter(true);
      expect(await readWhenBuilt(() => host.post("/graphql", extra))).toEqual({
        data: { risk: { extra: { results: [] } } },
      });
      await host.applyPackage(owner, [ordinary("risk", "greet", "plain")]);
      await host.install(amended);
      await stage(amended);
      expect(await host.post("/graphql", managed)).toMatchObject(building);
      expect(await host.post("/graphql", extra)).toMatchObject(denied);
      expect(
        await host.post(
          "/graphql",
          "query Q{risk{main{results{documentId}} ...X}} fragment X on RiskQueries { extra{results{documentId}} }",
        ),
      ).toMatchObject(denied);
    } finally {
      await host.close();
    }
  },
);

it.each(["apollo", "stitching", "mercurius"] as const)(
  "%s distinguishes a pending ordinary sibling from an unknown field",
  async (gateway) => {
    let allowed = true;
    const host = await boot(gateway, true, false, () =>
      Promise.resolve(allowed),
    );
    const mixed =
      "query Q { ...X r:risk{main{results{documentId}}} } fragment X on Query { n:note }";
    try {
      await host.applyPackage(owner, [
        ordinary("risk", "old", "plain"),
        ordinary("notes", "before", "plain"),
      ]);
      await host.manager.applyPackageSubgraphs(
        new Map([
          [owner, [publication(original), ordinary("notes", "note", "new")]],
        ]),
        "graphql",
        false,
      );
      await host.expectApproved("/graphql/risk");
      expect(await host.post("/graphql/notes", "{note}")).toEqual({
        data: { note: "new" },
      });
      expect(await host.post("/graphql", mixed)).toMatchObject(building);
      expect(
        await host.post("/graphql", mixed.replace("n:note", "n:absent")),
      ).toMatchObject(denied);
      allowed = false;
      expect(await host.post("/graphql", mixed)).toMatchObject(denied);
      allowed = true;
      await host.manager.updateRouter(true);
      expect(await readWhenBuilt(() => host.post("/graphql", mixed))).toEqual({
        data: { n: "new", r: approved.data.risk },
      });
    } finally {
      await host.close();
    }
  },
);

it.each(["apollo", "stitching", "mercurius"] as const)(
  "%s recognizes a first approved publication before its first composition",
  async (gateway) => {
    let allowed = true;
    const host = await boot(gateway, true, false, () =>
      Promise.resolve(allowed),
    );
    try {
      await host.applyPackage(owner, []);
      await host.manager.applyPackageSubgraphs(
        new Map([[owner, [publication(original)]]]),
        "graphql",
        false,
      );
      expect(await host.post("/graphql", managed)).toMatchObject(building);
      allowed = false;
      expect(await host.post("/graphql", managed)).toMatchObject(denied);
      allowed = true;
      await host.manager.updateRouter(true);
      await host.expectApproved("/graphql");
    } finally {
      await host.close();
    }
  },
);

it("rechecks the served field in a mixed pending read if admission changes", async () => {
  let revoke = false;
  let pause = false;
  const checking = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const host = await boot("stitching", true, true, async (_user, handle) => {
    if (handle.name !== "main") return true;
    const allowed = !revoke;
    if (pause) {
      checking.resolve();
      await finish.promise;
    }
    return allowed;
  });
  try {
    await host.applyPackage(owner, [publication(original)]);
    await host.manager.applyPackageSubgraphs(
      new Map([[owner, [publication(extended)]]]),
      "graphql",
      false,
    );
    pause = true;
    const mixed = host.post(
      "/graphql",
      "{risk{main{results{documentId}} extra{results{documentId}}}}",
    );
    expect(await Promise.race([checking.promise, mixed])).toBeUndefined();
    revoke = true;
    finish.resolve();
    expect(await mixed).toMatchObject(denied);
    expect(
      await host.post("/graphql", "{risk{extra{results{documentId}}}}"),
    ).toMatchObject(building);
  } finally {
    finish.resolve();
    await host.close();
  }
});

it.each(["remove", "change", "renew"] as const)(
  "checks the latest pending publication when an edit races admission (%s)",
  async (edit) => {
    const wait = Promise.withResolvers<void>();
    const checking = Promise.withResolvers<void>();
    const composing = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    let pause = false;
    const host = await boot("stitching", true, false, async () => {
      if (pause) {
        checking.resolve();
        await wait.promise;
      }
      return true;
    });
    try {
      await host.applyPackage(owner, []);
      await host.manager.applyPackageSubgraphs(
        new Map([[owner, [publication(original)]]]),
        "graphql",
        false,
      );
      const compose = host.gatewayAdapter.updateSupergraph.bind(
        host.gatewayAdapter,
      );
      vi.spyOn(host.gatewayAdapter, "updateSupergraph").mockImplementationOnce(
        async () => {
          composing.resolve();
          await finish.promise;
          return compose();
        },
      );
      const update = host.manager.updateRouter(true);
      await composing.promise;
      await host.expectApproved("/graphql/risk");
      expect(await host.post("/graphql", managed)).toMatchObject(building);
      pause = true;
      const reading = host.post("/graphql", managed);
      expect(await Promise.race([checking.promise, reading])).toBeUndefined();
      pause = false;
      const replacement = publication(
        original,
        Subgraph,
        "new",
        edit === "change" ? "otherKey" : "value",
      );
      await host.manager.applyPackageSubgraphs(
        new Map([[owner, edit === "remove" ? [] : [replacement]]]),
        "graphql",
        false,
      );
      wait.resolve();
      expect(await reading).toMatchObject(edit === "renew" ? building : denied);
      finish.resolve();
      await update;
    } finally {
      finish.resolve();
      wait.resolve();
      await host.close();
    }
  },
);

it.each(["apollo", "stitching", "mercurius"] as const)(
  "%s publishes ordinary edits after all managed fields were removed and a changed key returns",
  async (gateway) => {
    const host = await boot(gateway);
    const check = async (greet: string) => {
      for (const path of paths)
        expect(await host.post(path, "{greet}")).toEqual({ data: { greet } });
    };
    try {
      await host.applyPackage(owner, [ordinary("risk", "greet", "plain")]);
      await check("plain");
      expect(() => host.manager.validateIndexRoutes()).toThrow(
        /Unknown publication/,
      );
      await host.manager.applyPackageSubgraphs(
        new Map([
          [owner, [publication(original, Subgraph, "changed", "otherKey")]],
        ]),
        "graphql",
        false,
      );
      // The old composed schema still has no managed fields. Keep ordinary
      // operations available while applying the new discovery boundary.
      expect(await host.post("/graphql", "{hostPing}")).toEqual({
        data: { hostPing: "pong" },
      });
      expect(await host.post("/graphql", managed)).toMatchObject(denied);
      expect(
        await host.post("/graphql", '{__type(name:"RiskQueries"){name}}'),
      ).toMatchObject(building);
      await host.manager.updateRouter(true);
      await check("changed");
      for (const path of paths) {
        expect(await host.post(path, managed)).toMatchObject(denied);
        expect(
          await host.post(path, '{__type(name:"RiskQueries"){name}}'),
        ).toEqual({
          data: { __type: null },
        });
      }
      await host.applyPackage(owner, [
        publication(original, Subgraph, "restored"),
      ]);
      await check("restored");
      for (const path of paths) await host.expectApproved(path);
    } finally {
      await host.close();
    }
  },
);

it.each(["apollo", "stitching", "mercurius"] as const)(
  "%s moves an HTTP route between siblings on one save with the new owner first",
  async (gateway) => {
    const host = await boot(gateway);
    const setups: string[] = [];
    const url = host.origin + "/api/" + owner + "/status";
    const routed = (Base: typeof Subgraph, name: string, serve: boolean) =>
      class extends Base {
        private route?: { dispose(): void };
        override onSetup() {
          setups.push(name);
          if (serve)
            this.route = this.http.get("status", () => new Response(name));
          return Promise.resolve();
        }
        override onDisconnect() {
          this.route?.dispose();
          return Promise.resolve();
        }
      };
    const risk = (name: string, serve: boolean) =>
      routed(publication(original, Subgraph, name), name, serve);
    const notes = (name: string, serve: boolean) =>
      routed(ordinary("notes", "note", name), name, serve);
    try {
      await host.applyPackage(owner, [risk("one", true), notes("a", false)]);
      expect(await (await fetch(url)).text()).toBe("one");
      setups.length = 0;
      await host.applyPackage(owner, [notes("b", true), risk("two", false)]);
      expect(await (await fetch(url)).text()).toBe("b");
      expect(setups.sort()).toEqual(["b", "two"]);
      expect(await host.post("/graphql", "{greet note}")).toEqual({
        data: { greet: "two", note: "b" },
      });
      await host.expectApproved("/graphql");
      setups.length = 0;
      await host.applyPackage(owner, [risk("three", true), notes("c", false)]);
      expect(await (await fetch(url)).text()).toBe("three");
      expect(setups.sort()).toEqual(["c", "three"]);
      await host.applyPackage(owner, [
        notes("conflict", true),
        risk("four", true),
      ]);
      expect(await (await fetch(url)).text()).toBe("four");
      expect(await host.post("/graphql", "{greet note}")).toEqual({
        data: { greet: "four", note: "c" },
      });
    } finally {
      await host.close();
    }
  },
);

it("keeps route ownership across consecutive saves before the first router refresh", async () => {
  const host = await startSubgraphHost({ gateway: "stitching" });
  const status = (name: string, value: string) =>
    class extends ordinary(name, name, value) {
      override onSetup() {
        this.http.get(name, () => new Response(value));
        return Promise.resolve();
      }
    };
  try {
    for (const value of ["first", "second"]) {
      await host.manager.applyPackageSubgraphs(
        new Map([[owner, [status("alpha", value), status("beta", value)]]]),
        "graphql",
        false,
      );
      for (const name of ["alpha", "beta"]) {
        const route = await fetch(host.origin + "/api/" + owner + "/" + name);
        expect(route.status).toBe(200);
        expect(await route.text()).toBe(value);
      }
    }
    await host.manager.updateRouter(true);
    expect(await host.post("/graphql", "{alpha beta}")).toEqual({
      data: { alpha: "second", beta: "second" },
    });
  } finally {
    await host.close();
  }
});

it("discards a prepared route change when shutdown interrupts another hook", async () => {
  const host = await startSubgraphHost({ gateway: "stitching" });
  const started = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const disconnects: string[] = [];
  const status = (version: string) =>
    class extends ordinary("alpha", "alpha", version) {
      override onSetup() {
        this.http.get("status", () => new Response(version));
        return Promise.resolve();
      }
      override onDisconnect() {
        const current = host.manager.getSubgraphByName("alpha") === this;
        disconnects.push(version + (current ? " mounted" : " staged"));
        return Promise.resolve();
      }
    };
  class Slow extends ordinary("beta", "beta", "second") {
    override onSetup() {
      started.resolve();
      return resume.promise;
    }
  }
  try {
    await host.applyPackage(owner, [status("first")]);
    const applying = host.manager.applyPackageSubgraphs(
      new Map([[owner, [status("second"), Slow]]]),
      "graphql",
      false,
    );
    await started.promise;
    const response = await fetch(host.origin + "/api/" + owner + "/status");
    expect(await response.text()).toBe("first");
    const shutdown = host.manager.shutdown();
    resume.resolve();
    await Promise.all([shutdown, applying]);
    expect(disconnects).toEqual(["first mounted", "second staged"]);
  } finally {
    resume.resolve();
    await host.close();
  }
});
