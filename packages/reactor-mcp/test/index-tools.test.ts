import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ReactorBuilder, ReactorClientBuilder } from "@powerhousedao/reactor";
import { IndexQueryError } from "document-model";
import { expect, it, vi } from "vitest";
import { createServer, type IndexToolRead } from "../src/index.js";
import { createP256Signer } from "./utils/p256-signer.js";

async function connect(read?: IndexToolRead) {
  const module = await new ReactorClientBuilder()
    .withReactorBuilder(new ReactorBuilder())
    .withSigner(await createP256Signer())
    .buildModule();
  const server = await createServer({ client: module.client, indexRead: read });
  const client = new Client({ name: "reader", version: "1" });
  const [left, right] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(right), client.connect(left)]);
  return {
    client,
    async close() {
      await client.close();
      await server.close();
      await module.reactorModule?.shutdown();
    },
  };
}

const request = {
  formatVersion: 1,
  id: { packageName: "@example/billing", name: "byRegion" },
  kind: "ordered",
  planDigest: "sha256:" + "a".repeat(64),
  options: { eq: ["DE"], consistency: "complete", failOnProjectionError: true },
};

it("keeps managed reads off the default tool surface even with a signed client", async () => {
  const { client, close } = await connect();
  try {
    const { tools } = await client.listTools();
    expect(
      tools.filter((t) =>
        ["inspectIndexes", "queryIndex", "explainIndex"].includes(t.name),
      ),
    ).toEqual([]);
  } finally {
    await close();
  }
});

it("uses only the supplied read capability and gives agents a stable error and repair", async () => {
  const page = {
    results: [],
    coverage: "complete",
    partial: false,
    nextCursor: null,
    ranking: null,
  };
  const read = vi
    .fn<IndexToolRead>()
    .mockResolvedValueOnce(page)
    .mockRejectedValueOnce(
      Object.assign(new IndexQueryError("INDEX_DENIED"), {
        message: "private cause",
      }),
    )
    .mockRejectedValueOnce(new Error("private cause"))
    .mockResolvedValueOnce({ raw: "private cause" });
  const { client, close } = await connect(read);
  try {
    const names = ["inspectIndexes", "explainIndex", "queryIndex"];
    const { tools } = await client.listTools();
    expect(
      tools
        .filter((t) => names.includes(t.name) && t.annotations?.readOnlyHint)
        .map((t) => t.name)
        .sort(),
    ).toEqual(names.sort());
    const inspect = tools.find((tool) => tool.name === "inspectIndexes");
    expect(inspect?.description).toContain("request");
    const tool = tools.find((tool) => tool.name === "queryIndex");
    for (const option of ["eq", "prefix", "range", "cursor"]) {
      expect(JSON.stringify(tool?.inputSchema)).toContain(option);
    }
    const query = (data: unknown) =>
      client.callTool({ name: "queryIndex", arguments: { request: data } });
    expect(
      await query({ ...request, subject: { address: "other" } }),
    ).toMatchObject({ isError: true });
    expect(read).not.toHaveBeenCalled();
    expect(await query(request)).toMatchObject({ structuredContent: page });
    expect(read).toHaveBeenCalledWith(
      { method: "queryIndex", request },
      expect.any(AbortSignal),
    );
    for (const code of [
      "INDEX_DENIED",
      "INDEX_UNAVAILABLE",
      "INDEX_UNAVAILABLE",
    ] as const) {
      const failure = await query(request);
      expect(failure).toMatchObject({
        isError: true,
        _meta: { error: new IndexQueryError(code).toJSON() },
      });
      expect(JSON.stringify(failure)).not.toContain("private cause");
    }
  } finally {
    await close();
  }
});
