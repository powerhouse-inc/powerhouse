import { MemoryKeyStorage, RenownCryptoBuilder } from "@renown/sdk/node";
import { indexId, indexTransportRequest } from "document-model";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { z } from "zod";
import { bootSwitchboard } from "./boot-helpers.js";
import { InvoiceV1 } from "./fixtures/index-package/document-models/index.js";
import { withMcpClient } from "./mcp-client.js";

const reader = "0x1111111111111111111111111111111111111111";
const other = "0x2222222222222222222222222222222222222222";
const invoice = InvoiceV1.indexes.byStatus;
const path = fileURLToPath(
  new URL("./fixtures/index-package", import.meta.url),
);

async function headers(port: number, address: string) {
  const signer = await new RenownCryptoBuilder()
    .withKeyPairStorage(new MemoryKeyStorage())
    .build();
  const bearer = await signer.getBearerToken(address, {
    aud: `127.0.0.1:${port}`,
  });
  return { authorization: `Bearer ${bearer}` };
}

it.each(["apollo", "stitching"] as const)(
  "binds MCP reads to the admitted user and tool route on %s",
  async (gatewayAdapter) => {
    const root = await mkdtemp(join(tmpdir(), "switchboard-index-tools-"));
    const configFile = join(root, "powerhouse.config.json");
    let admitted = true;
    let visible = true;
    let host: Awaited<ReturnType<typeof bootSwitchboard>> | undefined;
    try {
      await writeFile(configFile, "{}");
      host = await bootSwitchboard(
        {
          configFile,
          server: { port: 0, gatewayAdapter },
          features: { workflows: false, mcp: true },
          storage: {
            reactor: { url: join(root, "reactor") },
            readModel: { url: join(root, "reads") },
            userDataDir: root,
          },
          identity: { keypairPath: join(root, "identity.json") },
          packages: { disableLocal: true, list: [path] },
          auth: {
            enabled: true,
            admins: [reader, other],
            skipCredentialVerification: true,
            renown: { switchboardUrl: "http://127.0.0.1:9/graphql" },
          },
          indexes: {
            routes: [{ kind: "tool", plans: [indexId(invoice)] }],
            audiences: { finance: { policy: "billing-readers", version: 3 } },
          },
        },
        {
          indexAccess: {
            resolvePolicy: () => () => false,
            admit: (user) =>
              admitted && user?.address === reader && !!user.appKey,
            authorize: (user) => visible && user?.address === reader,
          },
          indexPolicy: { tenant: "demo", revision: "1", canRead: () => true },
        },
        {},
      );
      const { port, reactor } = host;
      const { documentId } = await (
        await reactor.write.create(InvoiceV1.utils.createDocument())
      ).readable;
      const base = `http://127.0.0.1:${port}`;
      const { request } = indexTransportRequest(invoice, {
        eq: ["SENT"],
        consistency: "complete",
        failOnProjectionError: true,
      });
      const identity = await headers(port, reader);
      const denied = {
        isError: true,
        _meta: { error: { code: "INDEX_DENIED" } },
      };
      const page = {
        structuredContent: {
          results: [{ documentId }],
          coverage: "complete",
          partial: false,
        },
      };
      await withMcpClient(base, identity, async (call) => {
        const catalog = await call("inspectIndexes");
        expect(catalog).toMatchObject({
          structuredContent: {
            entries: [{ id: indexId(invoice), modes: { subscribe: false } }],
          },
        });
        const entry = z
          .object({
            entries: z.tuple([
              z.object({
                request: z.object({
                  id: z.object({
                    documentType: z.string(),
                    version: z.number(),
                    name: z.string(),
                  }),
                  kind: z.literal("ordered"),
                  formatVersion: z.literal(1),
                  reference: z.uuid(),
                  options: z.record(z.string(), z.unknown()),
                }),
              }),
            ]),
          })
          .parse(catalog.structuredContent).entries[0];
        expect(JSON.stringify(catalog)).not.toContain(invoice.planDigest);
        expect(entry.request.id).toEqual(request.id);
        const selected = {
          ...entry.request,
          options: { ...entry.request.options, eq: ["SENT"] },
        };
        expect(await call("explainIndex", { request: selected })).toMatchObject(
          {
            structuredContent: { binding: "matched" },
          },
        );
        expect(await call("queryIndex", { request: selected })).toMatchObject(
          page,
        );
        expect(
          await call("queryIndex", {
            request: { ...selected, reference: crypto.randomUUID() },
          }),
        ).toMatchObject({
          isError: true,
          _meta: { error: { code: "INDEX_PLAN_MISMATCH" } },
        });
        expect(
          await call("queryIndex", {
            request: { ...selected, planDigest: invoice.planDigest },
          }),
        ).toMatchObject({ isError: true });
        expect(
          await call("explainIndex", { request, probe: { documentId } }),
        ).toMatchObject({
          structuredContent: { binding: "matched", failure: null },
        });
        const query = () => call("queryIndex", { request });
        expect(await query()).toMatchObject(page);
        await withMcpClient(
          base,
          await headers(port, other),
          async (otherCall) => {
            expect(await otherCall("inspectIndexes")).toMatchObject({
              structuredContent: { entries: [] },
            });
            expect(
              await otherCall("queryIndex", { request: selected }),
            ).toMatchObject(denied);
            expect(await otherCall("queryIndex", { request })).toMatchObject(
              denied,
            );
          },
        );
        visible = false;
        expect(await call("queryIndex", { request: selected })).toMatchObject({
          structuredContent: { results: [] },
        });
        expect(await query()).toMatchObject({
          structuredContent: { results: [] },
        });
        visible = true;
        expect(await query()).toMatchObject(page);
        admitted = false;
        expect(await call("queryIndex", { request: selected })).toMatchObject(
          denied,
        );
        expect(
          await call("queryIndex", {
            request: { ...selected, reference: crypto.randomUUID() },
          }),
        ).toMatchObject(denied);
        expect(await query()).toMatchObject(denied);
        admitted = true;
      });
      for (const allowed of [true, false]) {
        admitted = allowed;
        const raw = await fetch(`${base}/mcp`, {
          method: "POST",
          headers: {
            ...identity,
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: { name: "queryIndex", arguments: { request } },
          }),
        });
        const reply = await raw.text();
        expect(raw.headers.get("cache-control")).toContain("no-store");
        expect(reply).toContain(allowed ? documentId : "INDEX_DENIED");
      }
      admitted = true;
      const result = await fetch(`${base}/graphql/r`, {
        method: "POST",
        headers: { ...identity, "content-type": "application/json" },
        body: JSON.stringify({
          query: "query { inspectIndexes(formatVersion:1) }",
        }),
      });
      expect(await result.json()).toMatchObject({
        errors: [{ extensions: { code: "INDEX_DENIED" } }],
      });
    } finally {
      await host?.shutdown();
      await rm(root, { recursive: true, force: true });
    }
  },
  120000,
);
