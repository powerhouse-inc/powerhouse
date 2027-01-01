import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import * as documentModel from "../../index.js";
import * as definitionEntry from "@powerhousedao/shared/definition";

const SHARED = resolve(import.meta.dirname, "../../../shared");
const SHARED_DOCUMENT_MODEL = resolve(SHARED, "document-model");

/** The bare specifiers the entry's files import at run time. The walk stops at shared's document-model. */
function runtimeImports(entry: string): readonly string[] {
  const bare = new Set<string>();
  const seen = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const source = readFileSync(file, "utf8");
    for (const [, specifier] of source.matchAll(
      /^(?:import|export)\s+(?!type\b)[^;]*?from\s+"([^"]+)"/gms,
    )) {
      if (specifier.startsWith(".")) {
        const target = resolve(
          dirname(file),
          specifier.replace(/\.js$/, ".ts"),
        );
        if (target.startsWith(SHARED_DOCUMENT_MODEL)) {
          bare.add("@powerhousedao/shared/document-model");
        } else {
          visit(target);
        }
      } else {
        bare.add(specifier);
      }
    }
  };
  visit(resolve(SHARED, entry));
  return [...bare].sort();
}

describe("the package entry", () => {
  it("exports the authoring surface beside the existing one", () => {
    const entry = Object.entries(definitionEntry);
    const names = entry.map(([name]) => name).sort();
    expect(names).toStrictEqual([
      "DefinitionError",
      "IndexCandidateProjection",
      "IndexQueryError",
      "IndexSelectorHistory",
      "ModelIndexError",
      "SUBGRAPH_PROTOCOL",
      "appendIndexPackages",
      "assertSameIndexExports",
      "bindModelIndexProgram",
      "bindPackageIndex",
      "bindPackageIndexPrograms",
      "canonicalIndexJson",
      "captureIndexOptions",
      "checkIndexSelectorRevision",
      "compareIndexHits",
      "compileSubgraph",
      "createIndexSelectorExecutor",
      "createSubgraphEntryBuilders",
      "decodeIndexCatalog",
      "decodeIndexExplanation",
      "decodeIndexPage",
      "decodeIndexRanking",
      "defaultIndexLimits",
      "defineDocumentModel",
      "defineDocumentModelFamily",
      "defineIndex",
      "effectiveIndexLimits",
      "encodeIndexKey",
      "evaluatePackageIndex",
      "externalFacts",
      "from",
      "hasIndexCandidates",
      "historyBucketBounds",
      "historySourceFields",
      "hostScalars",
      "indexCandidateObservations",
      "indexCandidateTargets",
      "indexDigest",
      "indexFailure",
      "indexHitPosition",
      "indexHitRetentionBytes",
      "indexId",
      "indexReadSignature",
      "indexSelectorLanguage",
      "indexTransportError",
      "indexTransportIssue",
      "indexTransportRequest",
      "inspectDocumentModelDefinition",
      "isHistoryBinding",
      "isIndexError",
      "isIndexErrorCode",
      "isLegacyDocumentModelModule",
      "markModelIndexSelector",
      "matchesIndexQuery",
      "materialize",
      "normalizeHistoryCut",
      "normalizeIndexQuery",
      "normalizeIndexScalar",
      "operations",
      "operationsByActionType",
      "permitsIndexDependency",
      "ph",
      "projectDocumentModelGraphQL",
      "projectIndexSource",
      "projectModelIndex",
      "projectSubgraphGraphQL",
      "readIndexPackage",
      "readSubgraphProtocol",
      "sealIndexPlan",
      "sealIndexSelectorProgram",
      "validateIndexAccess",
      "validateIndexHit",
      "validateIndexRestrictions",
      "validateIndexSelectorProgram",
      "validateModelIndex",
      "validatePackageIndex",
      "verifyIndexDigest",
      "verifySubgraphPublication",
    ]);
    const library = new Map(Object.entries(documentModel));
    for (const [name, value] of entry)
      expect(library.get(name), name).toBe(value);
    expect(typeof documentModel.createReducer).toBe("function");
    expect(typeof documentModel.baseActions).toBe("object");
  });

  it("checks selector replacements without committing a discarded proposal", () => {
    const { IndexSelectorHistory, readIndexPackage, sealIndexSelectorProgram } =
      documentModel;
    const source = (
      revision: number,
      answer: boolean,
      toolchain = "compiler",
    ) =>
      readIndexPackage("invoices", {
        indexSelectorPrograms: [
          sealIndexSelectorProgram({
            id: ["test/invoice", 1, "byPriority", "select"],
            revision,
            toolchain,
            body: ["array", [["literal", answer]]],
          }),
        ],
      })!;
    const initial = source(1, false);
    const active = new IndexSelectorHistory().withPackages([initial]);
    const refused = new Set([initial.indexSelectorPrograms![0].artifactDigest]);
    const retry = active
      .withPackages([initial], { refused })
      .withPackages([source(1, true)], { refused });
    expect(() => retry.withPackages([initial], { refused })).toThrow(
      /revision/,
    );
    expect(() => active.withPackages([source(1, true)])).toThrow(/revision/);
    const correction = source(1, true);
    const approved = new Set([
      correction.indexSelectorPrograms![0].artifactDigest,
    ]);
    const restored = active.withPackages([correction], { approved });
    expect(() => restored.withPackages([initial], { approved })).toThrow(
      /revision/,
    );
    expect(() =>
      active.withPackages([source(1, true, "other")], { approved }),
    ).toThrow(/revision/);
    expect(() =>
      active.withPackages([correction], { refused: approved, approved }),
    ).toThrow(/revision/);
    for (const history of [active, new IndexSelectorHistory()]) {
      for (const pair of [
        [initial, correction],
        [correction, initial],
      ]) {
        expect(() => history.withPackages(pair, { approved })).toThrow(
          /revision/,
        );
      }
    }
    expect(() =>
      active.withPackages([correction], {
        approved: new Set([...approved, ...refused]),
      }),
    ).toThrow(/revision/);
    const discarded = active.withPackages([source(2, true)]);
    const repaired = active.withPackages([source(2, false)]).withPackages([]);
    expect(() => discarded.withPackages([source(2, false)])).toThrow(
      /revision/,
    );
    expect(() => repaired.withPackages([source(1, true, "other")])).toThrow(
      /revision/,
    );
    expect(() => repaired.withPackages([initial])).not.toThrow();
    expect(() =>
      active.withPackages([source(1, false, "other")]),
    ).not.toThrow();
  });

  it("compiles and runs a model through the package root alone", async () => {
    const { defineDocumentModel, materialize, ph, projectModelIndex } =
      documentModel;
    const model = defineDocumentModel({
      id: "test/entry",
      name: "Entry",
      description: "",
      extension: "entry",
      version: 1,
      author: { name: "Powerhouse" },
      scopes: {
        global: {
          schema: ph.object("EntryState", {
            fields: { title: ph.String({ required: true }) },
          }),
          initialValue: { title: "" },
        },
        local: { schema: null, initialValue: {} },
      },
    });
    const titles = model.module("titles", {
      operations: ({ global }) => ({
        setTitle: global({
          input: ph.input({ fields: { title: ph.String({ required: true }) } }),
          reduce(state, input) {
            state.title = input.title;
          },
        }),
      }),
    });
    const Entry = materialize(
      model.version({
        modules: [titles],
        indexes: ({ doc, index, eb }) => ({
          byTitle: index(eb.fn<string>("lower", [doc.state.global.title])),
        }),
      }),
    );
    const document = Entry.reducer(
      Entry.utils.createDocument(),
      Entry.actions.setTitle({ title: "authored in TypeScript" }),
    );
    expect(document.state.global.title).toBe("authored in TypeScript");
    const rows = await projectModelIndex(Entry.indexes.byTitle, document);
    expect(rows.entries.map((hit) => hit.key)).toEqual([
      ["authored in typescript"],
    ]);
    expect(Entry.definition.kind).toBe("powerhouse.document-model");
    expect(
      Entry.documentModel.global.specifications[0].state.global.schema,
    ).toBe("type EntryState {\n  title: String!\n}\n");
  });

  it("throws a DefinitionError with structured diagnostics through the package root", () => {
    const { DefinitionError, defineDocumentModel, ph } = documentModel;
    let caught: unknown;
    try {
      defineDocumentModel({
        id: "test/entry",
        name: "Entry",
        description: "",
        extension: "entry",
        version: 0,
        author: { name: "Powerhouse" },
        scopes: {
          global: {
            schema: ph.object("EntryState", {
              fields: { title: ph.String({ required: true }) },
            }),
            initialValue: { title: "" },
          },
          local: { schema: null, initialValue: {} },
        },
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(DefinitionError);
    expect(
      (caught as InstanceType<typeof DefinitionError>).diagnostics.map(
        ({ code, path }) => ({ code, path }),
      ),
    ).toEqual([{ code: "PH-DM-DECLARATION-INVALID", path: ["version"] }]);
  });

  it("reaches no GraphQL runtime or Node built-in from the definition entry", () => {
    expect(runtimeImports("definition/index.ts")).toStrictEqual([
      "@powerhousedao/shared/document-model",
      "change-case",
      "kysely",
      "zod",
    ]);
  });
});
