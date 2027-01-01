import {
  Reactor,
  ReactorBuilder,
  supportsModelIndexes,
} from "@powerhousedao/reactor";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ViteDevServer } from "vite";
import { expect, it, vi } from "vitest";
import { bootSwitchboard } from "./boot-helpers.js";
import { InvoiceV1 } from "./fixtures/index-package/document-models/index.js";

const path = fileURLToPath(
  new URL("./fixtures/index-package", import.meta.url),
);
const development = vi.hoisted(() => ({
  started: [] as ViteDevServer[],
  closes: vi.fn(),
}));
vi.mock(import("@powerhousedao/reactor-api/vite"), async (load) => {
  const original = await load();
  return {
    ...original,
    async startViteServer(root, logger) {
      const vite = await original.startViteServer(root, logger);
      development.started.push(vite);
      const close = vite.close.bind(vite);
      vi.spyOn(vite, "close").mockImplementation(async () => {
        development.closes();
        return close();
      });
      return vite;
    },
  };
});

const query = `query SentInvoices {
  billing { invoices(eq:{status:SENT} consistency:COMPLETE failOnProjectionError:true limit:25) {
    results { documentId key {status} } coverage partial nextCursor
  } }
}`;

it.each(["apollo", "stitching"] as const)(
  "applies the host's route, audience and source policy with %s",
  async (gatewayAdapter) => {
    const root = await mkdtemp(join(tmpdir(), "switchboard-index-"));
    let host: Awaited<ReturnType<typeof bootSwitchboard>> | undefined;
    try {
      const configFile = join(root, "powerhouse.config.json");
      await writeFile(configFile, "{}");
      let admitted = true;
      let visible = true;
      const resolvePolicy = vi.fn(() => () => admitted);
      let revision = 0;
      const authorizationRevision = vi.fn(() => revision);
      host = await bootSwitchboard(
        {
          server: { port: 0, gatewayAdapter },
          storage: {
            reactor: { url: join(root, "reactor") },
            readModel: { url: join(root, "read-model") },
            userDataDir: root,
          },
          identity: { keypairPath: join(root, "identity.json") },
          features: { workflows: false, mcp: false },
          packages: { disableLocal: true, list: [path] },
          indexes: {
            routes: [
              {
                kind: "graphql",
                fields: [["billing", "BillingQueries.invoices"]],
              },
            ],
            audiences: { finance: { policy: "billing-readers", version: 3 } },
          },
          configFile,
        },
        {
          indexAccess: { resolvePolicy, authorizationRevision },
          indexPolicy: {
            tenant: "demo",
            revision: "1",
            authorizationRevision,
            canRead: () => visible,
          },
        },
        {},
      );
      const { reactor, port } = host;
      expect(resolvePolicy).toHaveBeenCalledWith({
        policy: "billing-readers",
        version: 3,
      });
      const { documentId, token } = await (
        await reactor.write.create(InvoiceV1.utils.createDocument())
      ).readable;
      if (!supportsModelIndexes(reactor.read))
        throw new Error("Missing managed index queries");
      const page = await reactor.read.queryIndex(InvoiceV1.indexes.byStatus, {
        eq: ["SENT"],
        consistency: "complete",
        consistencyToken: token,
      });
      expect(page.results.map((hit) => hit.documentId)).toEqual([documentId]);
      const send = async (endpoint: string, operation = query) => {
        const result = await fetch(`http://127.0.0.1:${port}${endpoint}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ query: operation }),
        });
        return result.json();
      };
      for (const endpoint of ["/graphql", "/graphql/billing"]) {
        admitted = visible = true;
        revision++;
        expect(await send(endpoint)).toEqual({
          data: {
            billing: {
              invoices: {
                results: [{ documentId, key: { status: "SENT" } }],
                coverage: "COMPLETE",
                partial: false,
                nextCursor: null,
              },
            },
          },
        });
        expect(
          await send(endpoint, query.replace("invoices(", "privateInvoices(")),
        ).toMatchObject({
          errors: [{ extensions: { code: "INDEX_DENIED" } }],
        });
        expect(authorizationRevision).toHaveBeenCalled();
        visible = false;
        revision++;
        expect(await send(endpoint)).toMatchObject({
          data: { billing: { invoices: { results: [] } } },
        });
        admitted = false;
        revision++;
        expect(await send(endpoint)).toMatchObject({
          errors: [{ extensions: { code: "INDEX_DENIED" } }],
        });
      }
    } finally {
      await host?.shutdown();
      await rm(root, { force: true, recursive: true });
    }
  },
  120000,
);

it("closes the dev server when the package loader fails before API startup", async () => {
  const root = await mkdtemp(join(tmpdir(), "switchboard-dev-"));
  const configFile = join(root, "powerhouse.config.json");
  await writeFile(configFile, "{}");
  const { VitePackageLoader } = await import("@powerhousedao/reactor-api/vite");
  const build = vi
    .spyOn(VitePackageLoader, "build")
    .mockImplementationOnce(() => {
      throw new Error("loader refused");
    });
  development.closes.mockClear();
  try {
    await expect(
      bootSwitchboard(
        {
          configFile,
          server: { port: 0, dev: true },
          storage: { userDataDir: root },
          features: { workflows: false, mcp: false },
          identity: { keypairPath: join(root, "identity.json") },
        },
        {},
        {},
      ),
    ).rejects.toThrow("loader refused");
    expect(development.closes).toHaveBeenCalledOnce();
  } finally {
    build.mockRestore();
    await Promise.all(
      development.started.splice(0).map((server) => server.close()),
    );
    await rm(root, { force: true, recursive: true });
  }
}, 60000);

it("stops a reactor built before a route refusal and can restart on the same stores", async () => {
  const root = await mkdtemp(join(tmpdir(), "switchboard-index-retry-"));
  const configFile = join(root, "powerhouse.config.json");
  await writeFile(configFile, "{}");
  development.closes.mockClear();
  const built = vi.spyOn(ReactorBuilder.prototype, "buildModule");
  const stopped = vi.spyOn(Reactor.prototype, "kill");
  const start = (field: string) =>
    bootSwitchboard(
      {
        configFile,
        server: { port: 0, dev: true },
        storage: {
          reactor: { url: join(root, "reactor") },
          readModel: { url: join(root, "reads") },
          userDataDir: root,
        },
        identity: { keypairPath: join(root, "identity.json") },
        features: { workflows: false, mcp: false },
        packages: { disableLocal: true, list: [path] },
        indexes: {
          routes: [{ kind: "graphql", fields: [["billing", field]] }],
          audiences: { finance: { policy: "billing-readers", version: 3 } },
        },
      },
      {
        indexAccess: { resolvePolicy: () => () => true },
        indexPolicy: { tenant: "demo", revision: "1", canRead: () => true },
      },
      {},
    );
  try {
    await expect(start("Typo.invoices")).rejects.toThrow(
      "Unknown publication billing.Typo.invoices",
    );
    expect(built).toHaveBeenCalledOnce();
    expect(stopped).toHaveBeenCalledOnce();
    const host = await start("BillingQueries.invoices");
    await host.shutdown();
    expect(stopped).toHaveBeenCalledTimes(2);
    expect(development.closes).toHaveBeenCalledTimes(2);
  } finally {
    await Promise.all(
      development.started.splice(0).map((server) => server.close()),
    );
    const modules = built.mock.settledResults;
    built.mockRestore();
    stopped.mockRestore();
    for (const result of modules) {
      if (result.type === "fulfilled") await result.value.shutdown();
    }
    await rm(root, { force: true, recursive: true });
  }
}, 120_000);
