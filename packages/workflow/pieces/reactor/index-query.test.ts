import { IndexQueryError } from "document-model";
import { describe, expect, it, vi } from "vitest";
import { indexQueryAction } from "./lib/actions/index-query.js";

const propsValue = {
  subgraph: "mail",
  query: "query Mail { inbox: mail { messages { subject } version } }",
};
const data = { inbox: { messages: [], version: "1" } };
const failed = new IndexQueryError("INDEX_INCOMPLETE");
const errors = [
  ["inbox", "messages"],
  ["audit", "messages", 2],
].map((path) => ({
  path,
  message: "private detail",
  extensions: { ...failed.toJSON(), sql: "private", stacktrace: ["trace"] },
}));

function run(answer: unknown) {
  const query = vi.fn().mockResolvedValue(answer);
  return indexQueryAction.run({ reactor: { query }, propsValue } as never);
}

describe("Query index", () => {
  it("returns a successful empty list with its sibling version", async () => {
    await expect(run({ data })).resolves.toEqual(data);
  });

  it.each([null, data])(
    "checks errors before data, retaining paths and preventing an upsert",
    async (result) => {
      const write = vi.fn();
      const error: unknown = await Promise.resolve(
        run({ data: result, errors }),
      ).then(write, (error: unknown) => error);
      expect(write).not.toHaveBeenCalled();
      expect(error).toMatchObject({
        code: failed.code,
        repair: "checkFailure",
        retryable: false,
        message: failed.message,
        errors: errors.map(({ path }) => ({
          path,
          extensions: { code: failed.code },
        })),
      });
      expect(
        JSON.stringify((error as { errors: unknown[] }).errors),
      ).not.toMatch(/private|sql|trace/);
    },
  );

  it.each([
    {},
    null,
    { data: null },
    { data: false },
    { data: [] },
    { data, errors: {} },
    { data, errors: [{ message: "x", extensions: { code: "INDEX_UNKNOWN" } }] },
  ])(
    "rejects malformed answers without inventing an empty object",
    async (answer) => {
      await expect(run(answer)).rejects.toMatchObject({
        code: "INDEX_UNAVAILABLE",
        retryable: false,
        repair: "stop",
      });
    },
  );
});
