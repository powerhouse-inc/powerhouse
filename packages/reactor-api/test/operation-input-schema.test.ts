import type { DocumentModelModule } from "@powerhousedao/shared/document-model";
import { defineDocumentModel, materialize, ph } from "document-model";
import { print } from "graphql";
import { expect, it } from "vitest";
import { generateDocumentModelSchema } from "../src/utils/create-schema.js";

const fields = { id: ph.OID({ required: true }), tags: ph.list(ph.String()) };

function ledger(form: "plain" | "wrapped"): DocumentModelModule {
  const context = defineDocumentModel({
    id: "test/ledger",
    name: "Ledger",
    description: "",
    extension: "ledger",
    version: 1,
    author: { name: "Powerhouse" },
    scopes: {
      global: {
        schema: ph.object("LedgerState", { fields: { title: ph.String() } }),
        initialValue: { title: null },
      },
    },
  });
  const main = context.module("main", {
    operations: ({ global }) => ({
      addEntry: global({
        input: form === "plain" ? fields : ph.input({ fields }),
        reduce() {},
      }),
      clear: global({
        input: form === "plain" ? {} : ph.input({ fields: {} }),
        reduce() {},
      }),
    }),
  });
  return materialize(
    context.version({ modules: [main] }),
  ) as unknown as DocumentModelModule;
}

it("serves one schema for an operation input in either form", () => {
  const [plain, wrapped] = (["plain", "wrapped"] as const).map((form) =>
    print(generateDocumentModelSchema(ledger(form), { useNewApi: true })),
  );
  expect(plain).toContain("input Ledger_AddEntryInput {");
  expect(plain).toBe(wrapped);
});
