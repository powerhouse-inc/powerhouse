import {
  decodeIndexCatalog,
  decodeIndexExplanation,
  indexFailure,
  IndexQueryError,
  type IndexId,
} from "document-model";
import { z } from "zod";
import { defineTool, type ToolContext } from "./definition.js";

const name = z.string().min(1);
const record = z.record(z.string(), z.unknown());
const baseRequest = z.strictObject({
  formatVersion: z.literal(1),
  id: z.union([
    z.strictObject({ documentType: name, version: z.int().positive(), name }),
    z.strictObject({ packageName: name, name }),
  ]),
  kind: z.enum(["ordered", "text", "spatial", "vector", "hybrid"]),
  options: record.describe(
    "Supply required driveId, folderId and params from the signature. For ordered keys use eq for an exact tuple, or prefix for leading components and range (gt/gte, lt/lte) on the next component. Set direction to asc or desc. Use signature.search for ranked inputs and send them in search. For hybrid, supply channels in order and include bounded when required. For vector text, check modes.textEmbeddings for the zero-based channel, otherwise supply vector. When signature.cut is present supply a streams or snapshot cut. Use a positive integer limit up to limits.maxPageSize. Check this bound for INDEX_INVALID_QUERY. Copy a non-null nextCursor into cursor with other options unchanged. Omit cursor on the first page and stop at null.",
  ),
  consistencyToken: name.optional(),
});
const request = z.union([
  baseRequest.extend({
    reference: z
      .uuid()
      .describe(
        "Copy the reference from inspectIndexes. After a host restart, inspect again and verify the signature before retrying.",
      ),
  }),
  baseRequest.extend({
    planDigest: name.describe(
      "Use the plan digest from a checked package handle.",
    ),
  }),
]);
const probe = z.strictObject({
  documentId: name,
  arm: z.int().nonnegative().optional(),
});

export type IndexToolRequest = z.infer<typeof request>;

type IndexToolCall =
  | { method: "inspectIndexes" }
  | {
      method: "explainIndex";
      request: IndexToolRequest;
      probe?: z.infer<typeof probe>;
    }
  | { method: "queryIndex"; request: IndexToolRequest };

/** A request's admitted tool route. Never use the server's own read client here. */
export interface IndexToolRead {
  (call: IndexToolCall, signal?: AbortSignal): Promise<unknown>;
  readonly reference?: (id: IndexId) => string | undefined;
}

type Context = ToolContext<IndexToolRead>;
function catalogForTools(value: unknown, { client }: Context) {
  const catalog = decodeIndexCatalog(value);
  const referenceFor = client.reference;
  if (!referenceFor) return catalog;
  const entries = catalog.entries.map((entry) => {
    const { id, signature } = entry;
    const reference = referenceFor(id);
    if (!reference) throw new IndexQueryError("INDEX_UNAVAILABLE");
    return {
      ...entry,
      request: {
        formatVersion: 1,
        id:
          id.length === 3
            ? { documentType: id[0], version: id[1], name: id[2] }
            : { packageName: id[0], name: id[1] },
        kind: signature.kind,
        reference,
        options: { consistency: "complete", failOnProjectionError: true },
      },
    };
  });
  return { ...catalog, entries };
}

async function read({ client, signal }: Context, call: IndexToolCall) {
  try {
    signal?.throwIfAborted();
    const value = await client(call, signal);
    signal?.throwIfAborted();
    return value;
  } catch (error) {
    throw indexFailure(error);
  }
}

const annotations = { readOnlyHint: true, openWorldHint: false };
const page = z.strictObject({
  results: z.array(record),
  coverage: z.enum(["complete", "eventual"]),
  partial: z.boolean(),
  nextCursor: name.nullable(),
  ranking: record.nullish(),
});

export const indexTools = [
  defineTool({
    name: "inspectIndexes",
    title: "Inspect available indexes",
    description:
      "List admitted indexes, signatures and limits. Copy an entry's request into explainIndex or queryIndex and fill in its options. Templates request complete coverage and fail on projection errors. If the host supplies no request, use a checked package handle. A listing does not prove data readiness.",
    annotations,
    inputSchema: z.object({}),
    outputSchema: z.object({
      formatVersion: z.literal(1),
      kind: z.literal("powerhouse.index-catalog"),
      entries: z.array(record),
    }),
    execute: async (_, ctx: Context) =>
      catalogForTools(await read(ctx, { method: "inspectIndexes" }), ctx),
  }),
  defineTool({
    name: "explainIndex",
    title: "Explain an index query",
    description:
      "Validate a request against the checked plan and explain its order and limits. Supply a probe to check a document's current projection. A null failure reveals no document existence.",
    annotations,
    inputSchema: z.object({ request, probe: probe.optional() }),
    outputSchema: z.object({
      formatVersion: z.literal(1),
      kind: z.literal("powerhouse.index-explanation"),
      binding: z.literal("matched"),
      defaults: record,
      modes: record,
      limits: record,
      order: z.array(record),
      steps: z.array(z.string()),
      failure: record.nullish(),
    }),
    execute: async ({ request, probe }, ctx: Context) =>
      decodeIndexExplanation(
        await read(ctx, { method: "explainIndex", request, probe }),
        probe !== undefined,
      ),
  }),
  defineTool({
    name: "queryIndex",
    title: "Read one index page",
    description:
      "Use the request from inspectIndexes. Supply exactly one of reference or planDigest. For absence require consistency complete, failOnProjectionError true and complete, non-partial coverage. Stop at nextCursor null. Check isError first. Managed failures have _meta.error. For input schema errors check the request shape.",
    annotations,
    inputSchema: z.object({ request }),
    outputSchema: page,
    execute: async ({ request }, ctx: Context) => {
      const result = page.safeParse(
        await read(ctx, { method: "queryIndex", request }),
      );
      if (!result.success) throw new IndexQueryError("INDEX_UNAVAILABLE");
      return result.data;
    },
  }),
] as const;
