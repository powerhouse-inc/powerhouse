import {
  getInstalledIndexes,
  readIndexPackage,
  ReactorBuilder,
  ReactorClientBuilder,
} from "@powerhousedao/reactor";
import { driveDocumentModelModule } from "@powerhousedao/shared/document-drive";
import { testSigner } from "@powerhousedao/shared/testing";
import {
  defineDocumentModel,
  defineIndex,
  materialize,
  ph,
} from "document-model";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assert, expect, it, vi } from "vitest";
import type {
  SchemaBuilder,
  SubgraphSchemaEntry,
} from "../src/graphql/subgraph-class/schema-builder.js";
import { Subgraph } from "../src/graphql/subgraph-class/subgraph.js";
import { createIndexReplayHost } from "../src/graphql/subgraph-class/replay.js";
import { ImportPackageLoader } from "../src/packages/import-loader.js";
import { PackageManager } from "../src/packages/package-manager.js";
import { updateIndexPackages } from "../src/packages/package-listeners.js";
import { makeHarnessLogger } from "./utils/graphql-manager-harness.js";
import { indexAdminForOperator } from "../src/services/index-admin.js";
import { runAsCaller } from "../src/services/host-session-scope.js";
import {
  AuthorizationPolicy,
  createAuthorizationService,
} from "../src/services/authorization.service.js";
import { startSubgraphHost, type SubgraphHost } from "./utils/subgraph-host.js";

const level = ph.enum("RiskLevel", { values: ["LOW", "HIGHER"] });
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
          risk: ph.ref(level, { required: true }),
        },
      }),
      initialValue: { risk: "LOW" },
    },
  },
});
const actions = invoice.module("invoices", {
  operations: ({ global }) => ({
    assessRisk: global({
      input: { risk: ph.ref(level, { required: true }) },
      reduce(state, input) {
        state.risk = input.risk;
      },
    }),
  }),
});
const Invoice = materialize(
  invoice.version({
    modules: [actions],
    indexes: ({ doc, index }) => ({
      byRiskLevel: index(doc.state.global.risk).access({ audience: "finance" }),
    }),
  }),
);

const report = defineIndex({
  name: "invoicesByRisk",
  sources: { invoice: Invoice },
  query: ({ db }) => db.selectFrom("invoice").select("invoice.risk"),
  key: ["risk"],
});
it("requires a configured operator and an explicit status grant even under OPEN", async () => {
  const module = await new ReactorClientBuilder()
    .withSigner(await testSigner())
    .withReactorBuilder(
      new ReactorBuilder()
        .withDocumentModelSources([Invoice])
        .withIndexPolicy({ tenant: "test", revision: "1" }),
    )
    .buildModule();
  try {
    const open = createAuthorizationService({
      policy: AuthorizationPolicy.OPEN,
      defaultProtection: false,
      admins: ["operator"],
    });
    let address = "visitor";
    let allowed = true;
    const admin = indexAdminForOperator(module.documentView, () => ({
      address,
      tenant: "test",
      authorization: open.config,
      permits: (action) => allowed && action === "status",
    }));
    const status = () => admin.status(Invoice.indexes.byRiskLevel);
    expect(open.isSupremeAdmin(address)).toBe(true);
    await expect(status()).rejects.toMatchObject({ code: "INDEX_DENIED" });
    address = "operator";
    await expect(status()).resolves.toMatchObject({
      kind: "powerhouse.index-status",
      planDigest: Invoice.indexes.byRiskLevel.planDigest,
    });
    await expect(
      runAsCaller(
        { via: "host-session", address, hostSession: { id: "delegated" } },
        status,
      ),
    ).rejects.toMatchObject({ code: "INDEX_DENIED" });
    allowed = false;
    await expect(status()).rejects.toMatchObject({ code: "INDEX_DENIED" });
  } finally {
    await module.reactorModule?.shutdown();
  }
});
class Report extends Subgraph {
  static override readonly subgraphName = "reports";
  static override getSchema(
    schema: SchemaBuilder<Report>,
  ): readonly SubgraphSchemaEntry<Report>[] {
    return schema.indexQueries("reports", {
      typeName: "Reports",
      fields: { invoices: { index: report } },
    });
  }
}

it("loads a plans-only package, binds its declared owner and withdraws the field on removal", async () => {
  const root = await mkdtemp(join(tmpdir(), "ph-published-index-"));
  const name = "@example/reports";
  try {
    await writeFile(
      join(root, "package.json"),
      JSON.stringify({ name, version: "1.0.0", type: "module" }),
    );
    await mkdir(join(root, "document-models"));
    await writeFile(
      join(root, "document-models", "index.js"),
      "export const indexes = " +
        JSON.stringify({ invoicesByRisk: report }) +
        ";",
    );
    const manager = new PackageManager([new ImportPackageLoader()], {
      modelsOnly: [root],
    });
    const { indexPackages } = await manager.init();
    expect(indexPackages).toMatchObject([
      { packageName: name, indexes: { invoicesByRisk: { packageName: name } } },
    ]);
    const module = await new ReactorClientBuilder()
      .withSigner(await testSigner())
      .withReactorBuilder(
        new ReactorBuilder()
          .withDocumentModelSources([Invoice])
          .withModelIndexes(...indexPackages),
      )
      .buildModule();
    const { client } = module;
    try {
      expect(getInstalledIndexes(client.read)).toContainEqual(
        expect.objectContaining({ name: "invoicesByRisk", packageName: name }),
      );
      const doc = await (
        await client.write.create(Invoice.utils.createDocument())
      ).document();
      const replay = await createIndexReplayHost({
        readClient: client.read,
        writeClient: client.write,
        logger: makeHarnessLogger(),
        subgraphs: [Report],
        indexes: {
          routes: [
            { kind: "graphql", fields: [["reports", "Reports.invoices"]] },
          ],
          audiences: { finance: { policy: "member", version: 1 } },
          resolvePolicy: () => () => true,
        },
      });
      try {
        const request = {
          query:
            "{reports{invoices(consistency:COMPLETE){results{documentId key{risk}}}}}",
        };
        const first = await vi.waitUntil(
          async () => {
            const response = await replay.executeSubgraph("reports", request);
            if (
              response.errors?.length === 1 &&
              response.errors[0].extensions?.code === "INDEX_BUILDING"
            )
              return;
            return response;
          },
          { timeout: 10000 },
        );
        expect(first).toEqual({
          data: {
            reports: {
              invoices: {
                results: [{ documentId: doc.header.id, key: { risk: "LOW" } }],
              },
            },
          },
        });
        manager.removePackage(root);
        expect(manager.getIndexPackages()).toEqual([]);
        updateIndexPackages(
          module.reactorModule!.documentModelRegistry,
          indexPackages,
          manager.getIndexPackages(),
        );
        expect(await replay.executeSubgraph("reports", request)).toMatchObject({
          errors: [{ extensions: { code: "INDEX_DENIED" } }],
        });
        // Identical executable content published by a different package does
        // not inherit permission to take over this mounted GraphQL field.
        const other = readIndexPackage("@example/replacement", {
          indexes: { invoicesByRisk: report },
        });
        assert.isDefined(other);
        updateIndexPackages(
          module.reactorModule!.documentModelRegistry,
          [],
          [other],
        );
        expect(getInstalledIndexes(client.read)).toContainEqual(
          expect.objectContaining({
            packageName: other.packageName,
            planDigest: report.planDigest,
          }),
        );
        expect(await replay.executeSubgraph("reports", request)).toMatchObject({
          errors: [{ extensions: { code: "INDEX_DENIED" } }],
        });
      } finally {
        await replay.shutdown();
      }
    } finally {
      await module.reactorModule?.shutdown();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

class Risk extends Subgraph {
  static override readonly subgraphName = "risk";
  static override getSchema(
    schema: SchemaBuilder<Risk>,
  ): readonly SubgraphSchemaEntry<Risk>[] {
    return schema.indexQueries("risk", {
      typeName: "RiskQueries",
      fields: {
        risky: { index: Invoice.indexes.byRiskLevel, keyNames: ["level"] },
      },
    });
  }
}

const highRisk = `query HighRisk {
  risk {
    risky(eq:{level:HIGHER}, consistency:COMPLETE, failOnProjectionError:true, limit:1){
      results{documentId branch key{level}}
      coverage partial nextCursor
    }
  }
}`;

it("publishes committed invoice risk through host, plan and source checks", async () => {
  const module = await new ReactorClientBuilder()
    .withSigner(await testSigner())
    .withReactorBuilder(
      new ReactorBuilder()
        .withDocumentModelSources([driveDocumentModelModule, Invoice])
        .withIndexPolicy({
          tenant: "test",
          revision: "1",
          limits: {
            maxCursors: 1,
            maxPinnedSnapshots: 1,
            maxPageSize: 1,
            maxQueryBytes: 64,
          },
        }),
    )
    .buildModule();
  const { client } = module;
  let host: SubgraphHost | undefined;
  try {
    const {
      header: { id },
    } = await (
      await client.write.create(Invoice.utils.createDocument())
    ).document();
    const second = await (
      await client.write.create(Invoice.utils.createDocument())
    ).document();
    const third = await (
      await client.write.create(Invoice.utils.createDocument())
    ).document();
    const ids = [id, second.header.id, third.header.id].sort();
    for (const key of ids) {
      await (
        await client.write.execute(key, "main", [
          Invoice.actions.assessRisk({ risk: "HIGHER" }),
        ])
      ).readable;
    }
    let visible: string | undefined = id;
    let member = true;
    let unavailable = false;
    host = await startSubgraphHost({
      readClient: client.read,
      indexes: {
        routes: [{ kind: "graphql", fields: [["risk", "RiskQueries.risky"]] }],
        audiences: { finance: { policy: "member", version: 1 } },
        resolvePolicy: () => (user) => member && user?.address === "finance",
        authorize: (_user, documentId) => {
          if (unavailable && documentId === ids[1]) {
            unavailable = false;
            throw new Error("Access service temporarily offline");
          }
          return visible === undefined || documentId === visible;
        },
      },
    });
    await host.applyPackage("@test/invoices", [Risk]);
    expect(host.logger.error).not.toHaveBeenCalled();
    host.manager.validateIndexRoutes();
    for (const path of ["/graphql/risk", "/graphql"]) {
      expect(await host.post(path, highRisk, {}, "finance")).toEqual({
        data: {
          risk: {
            risky: {
              results: [
                { documentId: id, branch: "main", key: { level: "HIGHER" } },
              ],
              coverage: "COMPLETE",
              partial: false,
              nextCursor: null,
            },
          },
        },
      });
    }
    visible = undefined;
    const page = highRisk
      .replace("query HighRisk", "query HighRisk($after:String)")
      .replace("limit:1", "snapshot:true, cursor:$after");
    const first = await host.post("/graphql", page, {}, "finance");
    expect(first).toMatchObject({
      data: { risk: { risky: { nextCursor: expect.any(String) } } },
    });
    const after = (first.data as { risk: { risky: { nextCursor: string } } })
      .risk.risky.nextCursor;
    member = false;
    expect(
      await host.post("/graphql/risk", page, { after }, "finance"),
    ).toMatchObject({
      errors: [{ extensions: { code: "INDEX_DENIED" } }],
    });
    member = true;
    expect(
      await host.post("/graphql", page, { after }, "finance"),
    ).toMatchObject({
      errors: [{ extensions: { code: "INDEX_CURSOR_STALE" } }],
    });
    const retry = await host.post("/graphql", page, {}, "finance");
    const old = (retry.data as { risk: { risky: { nextCursor: string } } }).risk
      .risky.nextCursor;
    for (const path of ["/graphql/risk", "/graphql"]) {
      unavailable = true;
      const deferred = await host.post(path, page, { after: old }, "finance");
      expect.soft(deferred).toMatchObject({
        data: null,
        errors: [{ extensions: { code: "INDEX_UNAVAILABLE" } }],
      });
      expect(unavailable).toBe(false);
    }
    const omitted = page.replace("nextCursor", "");
    expect(
      await host.post("/graphql/risk", omitted, { after: old }, "finance"),
    ).toMatchObject({
      data: { risk: { risky: { results: [{ documentId: ids[1] }] } } },
    });
    const alias = page.replace("nextCursor", "resume:nextCursor");
    const resumed = await host.post(
      "/graphql",
      alias,
      { after: old },
      "finance",
    );
    expect(resumed).toMatchObject({
      data: {
        risk: {
          risky: {
            results: [{ documentId: ids[1] }],
            resume: expect.any(String),
          },
        },
      },
    });
    const resume = (resumed.data as { risk: { risky: { resume: string } } })
      .risk.risky.resume;
    expect(
      await host.post("/graphql/risk", page, { after: old }, "finance"),
    ).toMatchObject({
      errors: [{ extensions: { code: "INDEX_CURSOR_STALE" } }],
    });
    expect(
      await host.post("/graphql/risk", page, { after: resume }, "finance"),
    ).toMatchObject({
      data: {
        risk: {
          risky: { results: [{ documentId: ids[2] }], nextCursor: null },
        },
      },
    });
    visible = second.header.id;
    expect(await host.post("/graphql", highRisk, {}, "finance")).toMatchObject({
      data: {
        risk: {
          risky: { results: [{ documentId: visible }], nextCursor: null },
        },
      },
    });
    await (
      await client.write.execute(visible, "main", [
        Invoice.actions.assessRisk({ risk: "LOW" }),
      ])
    ).readable;
    expect(await host.post("/graphql", highRisk, {}, "finance")).toMatchObject({
      data: { risk: { risky: { results: [], nextCursor: null } } },
    });
    member = false;
    expect(await host.post("/graphql", highRisk, {}, "finance")).toMatchObject({
      errors: [{ extensions: { code: "INDEX_DENIED" } }],
    });
  } finally {
    await host?.close();
    await module.reactorModule?.shutdown();
  }
});
