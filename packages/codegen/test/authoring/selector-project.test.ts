import { PGlite } from "@electric-sql/pglite";
import {
  bindModelIndexProgram,
  createIndexSelectorExecutor,
  projectModelIndex,
  type IndexKeyOf,
  type IndexSelectorProgram,
} from "document-model";
import { previewIndex } from "document-model/tooling";
import { fileURLToPath } from "node:url";
import { expect, expectTypeOf, it } from "vitest";
import { compileIndexSelectors } from "../../src/codegen/index-selectors/index.js";
import { Invoice } from "./selector-invoice.js";

const compiled = compileIndexSelectors({
  entry: fileURLToPath(new URL("./selector-invoice.ts", import.meta.url)),
  documentType: "billing/invoice",
  version: 1,
});
function program(name: string): IndexSelectorProgram {
  const result = compiled.programs.find((item) => item.id[2] === name);
  if (!result) throw new Error(JSON.stringify(compiled.diagnostics));
  return result;
}
const selectorExecutor = createIndexSelectorExecutor(compiled.programs);
const options = { selectorExecutor };

function document(
  score: number,
  name = "Invoice",
  items: readonly { id: string; title: string; quantity: number }[] = [],
) {
  return {
    header: {
      id: "doc-1",
      branch: "main",
      name,
      slug: "invoice",
      documentType: "billing/invoice",
      createdAtUtcIso: "2024-01-01T00:00:00Z",
    },
    state: {
      document: { version: 1 },
      global: { riskScore: score, items },
      local: { favorite: false },
    },
  };
}

it("compiles the authored, typed model, binds both enum forms and replays the threshold and rename cases", async () => {
  expect(compiled.diagnostics).toEqual([]);
  expect(compiled.programs.map((p) => p.id[2])).toEqual([
    "byFavorite",
    "byItem",
    "byNote",
    "byReview",
    "byRiskLevel",
  ]);
  const { byRiskLevel, byReview } = Invoice.indexes;
  expectTypeOf<IndexKeyOf<typeof byRiskLevel>>().toEqualTypeOf<
    readonly ["HIGHER" | "LOW"]
  >();
  const risk = bindModelIndexProgram(
    byRiskLevel,
    program("byRiskLevel").programDigest,
  );
  const review = bindModelIndexProgram(
    byReview,
    program("byReview").programDigest,
  );
  expect(risk.key[0].enumValues).toEqual(review.key[0].enumValues);
  for (const [score, name, expected, flagged] of [
    [80, "Invoice", "LOW", "LOW"],
    [81, "Invoice", "HIGHER", "HIGHER"],
    [80, "Review invoice", "LOW", "HIGHER"],
  ] as const) {
    const fixture = document(score, name);
    const [a, b] = await Promise.all([
      projectModelIndex(risk, fixture, options),
      projectModelIndex(review, fixture, options),
    ]);
    expect(a.entries).toEqual([
      { key: [expected], documentId: "doc-1", branch: "main" },
    ]);
    expect(b.entries).toEqual([
      { key: [flagged], documentId: "doc-1", branch: "main" },
    ]);
  }
});

it("fails closed on missing evidence, denied descendants and incompatible programs", async () => {
  const { byRiskLevel, byReview } = Invoice.indexes;
  const review = bindModelIndexProgram(
    byReview,
    program("byReview").programDigest,
  );
  const fixture = document(80);
  await expect(
    projectModelIndex(byRiskLevel, fixture, options),
  ).rejects.toMatchObject({ code: "PH-DM-INDEX-CAPABILITY" });
  await expect(projectModelIndex(review, fixture)).rejects.toMatchObject({
    code: "PH-DM-INDEX-CAPABILITY",
  });
  const wrong = bindModelIndexProgram(
    byRiskLevel,
    program("byReview").programDigest,
  );
  await expect(
    projectModelIndex(wrong, fixture, options),
  ).rejects.toMatchObject({ code: "PH-DM-INDEX-REVISION" });
  const restricted = {
    ...options,
    restrictions: [
      {
        documentType: "billing/invoice",
        version: 1,
        deny: [["state", "global", "items", "title"]],
      },
    ],
  };
  await expect(
    projectModelIndex(review, fixture, restricted),
  ).rejects.toMatchObject({ code: "PH-DM-INDEX-ACCESS" });
  const narrow = bindModelIndexProgram(
    byRiskLevel,
    program("byRiskLevel").programDigest,
  );
  expect(
    (await projectModelIndex(narrow, fixture, restricted)).entries[0].key,
  ).toEqual(["LOW"]);
});

it("projects filtered item identities with payloads and rejects the entire run on a late duplicate", async () => {
  const items = [
    { id: "b", title: "Book", quantity: 2 },
    { id: "a", title: "Book", quantity: 1 },
    { id: "c", title: "Never", quantity: 0 },
  ];
  const handle = bindModelIndexProgram(
    Invoice.indexes.byItem,
    program("byItem").programDigest,
  );
  const { entries } = await projectModelIndex(
    handle,
    document(0, "Items", items),
    options,
  );
  expect(entries).toMatchObject([
    { itemId: "a", key: ["Book"], value: { quantity: 1 } },
    { itemId: "b", key: ["Book"], value: { quantity: 2 } },
  ]);
  await expect(
    projectModelIndex(
      handle,
      document(0, "Items", [...items, items[0]]),
      options,
    ),
  ).rejects.toMatchObject({ code: "PH-DM-INDEX-IDENTITY" });
  await expect(
    projectModelIndex(handle, document(0, "Items", items), {
      selectorExecutor: createIndexSelectorExecutor(compiled.programs, {
        instructions: 50,
      }),
    }),
  ).rejects.toMatchObject({ code: "PH-DM-INDEX-LIMIT" });
});

it("retains explicit null keys, skips a null result and keeps local reads local", async () => {
  const note = bindModelIndexProgram(
    Invoice.indexes.byNote,
    program("byNote").programDigest,
  );
  const favorite = bindModelIndexProgram(
    Invoice.indexes.byFavorite,
    program("byFavorite").programDigest,
  );
  const fixture = document(0);
  expect(
    (await projectModelIndex(note, fixture, options)).entries[0].key,
  ).toEqual([null]);
  expect(favorite.scope).toBe("local");
  expect((await projectModelIndex(favorite, fixture, options)).skipped).toEqual(
    [{ path: [], reason: "selector-skip" }],
  );
  fixture.state.local.favorite = true;
  expect(
    (await projectModelIndex(favorite, fixture, options)).entries[0].key,
  ).toEqual([0]);
});

it("replays canonical nested property order in offline preview across JSONB and reversed fixtures", async () => {
  const db = new PGlite();
  try {
    const original = document(0, "Invoice", [
      { title: "Book", quantity: 2, id: "one" },
    ]);
    const reversed = document(0, "Invoice", [
      { id: "one", quantity: 2, title: "Book" },
    ]);
    const {
      rows: [{ snapshot }],
    } = await db.query<{ snapshot: typeof original }>(
      "select $1::text::jsonb as snapshot",
      [JSON.stringify(original)],
    );
    const results = await Promise.all(
      [original, reversed, snapshot].map((fixture) =>
        previewIndex(Invoice.indexes.byItem, fixture, undefined, {
          programs: compiled.programs,
        }),
      ),
    );
    expect(results[0]).toMatchObject({
      status: "ok",
      entries: [
        {
          itemId: "one",
          key: ["Book"],
          value: { quantity: 2, fields: "id,quantity,title" },
        },
      ],
    });
    expect(results[1]).toEqual(results[0]);
    expect(results[2]).toEqual(results[0]);
  } finally {
    await db.close();
  }
}, 15_000);
