import { describe, expect, expectTypeOf, it } from "vitest";
import {
  defineIndex,
  indexReadSignature,
  type IndexArgsOf,
  type IndexHitOf,
  normalizeIndexQuery,
} from "@powerhousedao/shared/definition";
import {
  evaluatePackageIndex,
  validatePackageIndex,
} from "@powerhousedao/shared/definition/compiler/indexes/relations/index";
import { previewIndex, explainIndex } from "document-model/tooling";
import { Note, doc, rows } from "./fixtures.js";

const note = (id: string, title: string, body: string, x = 0, y = 0) =>
  doc(id, { title, body, x, y });
const searchNotes = defineIndex({
  name: "searchNotes",
  kind: "text",
  sources: { note: Note },
  query: ({ db }) => db.selectFrom("note").select(["note.title", "note.body"]),
  fields: ["title", "body"],
  analyzer: "english-v1",
});

describe("authorized search", () => {
  it("matches analyzed text in individual fields and keeps ranking independent of hidden inputs", async () => {
    validatePackageIndex(JSON.parse(JSON.stringify(searchNotes)), [Note]);
    expect(indexReadSignature(searchNotes).search).toEqual({
      kind: "text",
      analyzer: "english-v1",
      inputs: { text: "string", mode: ["terms", "phrase", "prefix"] },
    });
    expectTypeOf<
      IndexHitOf<typeof searchNotes>["score"]
    >().toEqualTypeOf<number>();
    expectTypeOf<IndexArgsOf<typeof searchNotes>["search"]>().toEqualTypeOf<{
      text: string;
      mode: "phrase" | "terms" | "prefix";
      externalProcessing?: string;
    }>();
    const input = await rows(searchNotes, {
      note: [
        note("x", "Release", "Notes"),
        note("b", "Release Notes", "release notes"),
        note("a", "Release notes", ""),
        note("c", "RELEASE NOTE", ""),
      ],
    });
    const query = normalizeIndexQuery(searchNotes, {
      search: { text: "release notes", mode: "phrase" },
    });
    expect(
      evaluatePackageIndex(searchNotes, input, query).map((h) => [
        h.documentId,
        h.score,
      ]),
    ).toEqual([
      ["b", 2],
      ["a", 1],
      ["c", 1],
    ]);
    expect(
      evaluatePackageIndex(
        searchNotes,
        { note: input.note.slice(2) },
        query,
      ).map((h) => h.score),
    ).toEqual([1, 1]);
    expect(
      evaluatePackageIndex(searchNotes, input, {
        search: { text: "the", mode: "terms" },
      }),
    ).toEqual([]);
    expect(
      evaluatePackageIndex(searchNotes, input, {
        search: { text: "ReL", mode: "prefix" },
      }),
    ).toHaveLength(4);
    expect(() =>
      evaluatePackageIndex(
        searchNotes,
        { note: [] },
        { search: { text: "release", mode: "phrase", externalProcessing: "" } },
      ),
    ).toThrow(expect.objectContaining({ code: "INDEX_INVALID_QUERY" }));
  });

  it("normalizes compatibility forms before tokenization and rejects malformed query strings", async () => {
    const input = await rows(searchNotes, {
      note: [
        note("wide", "Ｒｅｌｅａｓｅ Ｎｏｔｅｓ", ""),
        note("ligature", "oﬃce", ""),
      ],
    });
    expect(
      evaluatePackageIndex(searchNotes, input, {
        search: { mode: "phrase", text: "release notes" },
      }).map((h) => h.documentId),
    ).toEqual(["wide"]);
    expect(
      evaluatePackageIndex(searchNotes, input, {
        search: { mode: "terms", text: "office" },
      }).map((h) => h.documentId),
    ).toEqual(["ligature"]);
    for (const search of [
      { mode: ["terms"], text: "office" },
      { mode: "terms", text: "\ud800" },
    ]) {
      expect(() =>
        evaluatePackageIndex(searchNotes, { note: [] }, { search }),
      ).toThrow(expect.objectContaining({ code: "INDEX_INVALID_QUERY" }));
    }
  });

  it("binds a processing policy to a search request while keeping previews offline", async () => {
    const search = {
      text: "release",
      mode: "terms",
      externalProcessing: "notes-query-v2",
    } as const;
    expect(normalizeIndexQuery(searchNotes, { search }).search).toEqual(search);
    for (const externalProcessing of [
      42,
      "",
      " ",
      " https://destination",
      "https://destination",
    ]) {
      expect(() =>
        normalizeIndexQuery(searchNotes, {
          search: { ...search, externalProcessing },
        }),
      ).toThrow(expect.objectContaining({ code: "INDEX_INVALID_QUERY" }));
    }
    const fixture = {
      sources: { note: [] },
      membership: [],
      grants: { subject: "local", drives: [], documents: [] },
    };
    for (const report of [
      await previewIndex(searchNotes, fixture, { search }),
      await explainIndex(searchNotes, { search }),
    ]) {
      expect(report).toMatchObject({
        status: "invalid",
        error: { code: "INDEX_INVALID_QUERY" },
      });
    }
  });

  const places = defineIndex({
    name: "places",
    kind: "spatial",
    sources: { note: Note },
    query: ({ db }) => db.selectFrom("note").select(["note.x", "note.y"]),
    fields: ["x", "y"],
    system: "WGS84",
    units: "kilometers",
  });

  it("distinguishes an invalid search point from a bad coordinate in a visible row", async () => {
    const search = { nearest: [0, 0] } as const;
    const invalid = { code: "INDEX_INVALID_QUERY" };
    expect(() =>
      normalizeIndexQuery(places, { search: { nearest: [181, 1] } }),
    ).toThrow(expect.objectContaining(invalid));
    expect(() =>
      normalizeIndexQuery(places, { search, failOnProjectionError: false }),
    ).toThrow(expect.objectContaining(invalid));
    const input = await rows(places, {
      note: [note("valid", "", "", 0, 0), note("bad", "", "", 181, 1)],
    });
    expect(() => evaluatePackageIndex(places, input, { search })).toThrow(
      expect.objectContaining({
        code: "INDEX_EVALUATION_FAILED",
        repair: "reviewCalculation",
      }),
    );
  });

  it("handles antimeridian crossing, polar identity and inclusive boundaries", async () => {
    const input = await rows(places, {
      note: [
        note("a", "", "", 179, 1),
        note("b", "", "", -179, -1),
        note("c", "", "", 0, 0),
        note("pole", "", "", 90, 90),
      ],
    });
    expect(
      evaluatePackageIndex(places, input, {
        search: { box: [179, -1, -179, 1] },
      }).map((h) => h.documentId),
    ).toEqual(["a", "b"]);
    expect(
      evaluatePackageIndex(places, input, {
        search: { center: [0, 90], radius: 0 },
      }).map((h) => h.documentId),
    ).toEqual(["pole"]);
    expect(
      evaluatePackageIndex(places, input, { search: { nearest: [0, 0] } })[0]
        .documentId,
    ).toBe("c");
    const across = await rows(places, {
      note: [note("a", "", "", -179.9, 0), note("b", "", "", 179.9, 0)],
    });
    const nearest = evaluatePackageIndex(places, across, {
      search: { nearest: [180, 0] },
    });
    expect(nearest.map((hit) => hit.documentId)).toEqual(["a", "b"]);
    expect(nearest[0].distance).toBe(nearest[1].distance);
    expect(
      evaluatePackageIndex(places, across, {
        search: { center: [-180, 0], radius: nearest[0].distance },
      }),
    ).toEqual(nearest);
    const polar = await rows(places, {
      note: [note("a", "", "", 180, 80), note("b", "", "", 0, 80)],
    });
    const fromPole = evaluatePackageIndex(places, polar, {
      search: { nearest: [0, 90] },
    });
    expect(fromPole.map((hit) => hit.documentId)).toEqual(["a", "b"]);
    expect(fromPole[0].distance).toBe(fromPole[1].distance);
    expect(() =>
      evaluatePackageIndex(places, input, {
        search: { center: [0, 91], radius: 0 },
      }),
    ).toThrow(expect.objectContaining({ code: "INDEX_INVALID_QUERY" }));
  });

  it("checks vector signature and computes nearest neighbors in the authorized set", async () => {
    const embeddings = defineIndex({
      name: "embeddings",
      kind: "vector",
      sources: { note: Note },
      query: ({ db }) => db.selectFrom("note").select(["note.x", "note.y"]),
      fields: ["x", "y"],
      model: "tiny",
      revision: "v1",
      dimensions: 2,
      normalization: "l2",
      metric: "cosine",
    });
    const input = await rows(embeddings, {
      note: [note("a", "", "", 0, 1), note("b", "", "", 1, 1)],
    });
    const byText = {
      search: { text: "notes", model: "tiny" },
    } satisfies IndexArgsOf<typeof embeddings>;
    expect(normalizeIndexQuery(embeddings, byText).search).toEqual(
      byText.search,
    );
    expect(() =>
      evaluatePackageIndex(embeddings, { note: [] }, byText),
    ).toThrow(expect.objectContaining({ code: "INDEX_CAPABILITY_MISSING" }));
    const signature = indexReadSignature(embeddings);
    expect(signature.search).toEqual({
      kind: "vector",
      inputs: ["vector", "text"],
      model: "tiny",
      revision: "v1",
      dimensions: 2,
      normalization: "l2",
      metric: "cosine",
      precision: "float64",
      preprocessing: "identity-v1",
      zero: "reject",
    });
    const search = { vector: [1, 0] };
    const ambiguous: IndexArgsOf<typeof embeddings> = {
      // @ts-expect-error Choose either text or a vector.
      search: { ...search, text: "notes" },
    };
    expect(() => normalizeIndexQuery(embeddings, ambiguous)).toThrow();
    for (const bad of [
      { text: "" },
      { text: "  " },
      { text: "\uD800" },
      { text: "a", model: "other" },
      { text: "a", vector: null },
      { text: "a", metric: "dot" },
    ]) {
      expect(() => normalizeIndexQuery(embeddings, { search: bad })).toThrow(
        expect.objectContaining({ code: "INDEX_INVALID_QUERY" }),
      );
    }
    expect(
      evaluatePackageIndex(embeddings, input, { search }).map(
        (h) => h.documentId,
      ),
    ).toEqual(["b", "a"]);
    for (const request of [
      { vector: Object.assign(Array<number>(2), { 0: 1 }) },
      { vector: [0, 0] },
      { vector: [0] },
      { vector: [0, NaN] },
      { ...search, revision: "v2" },
      { ...search, metric: "dot" },
    ])
      expect(() =>
        evaluatePackageIndex(embeddings, { note: [] }, { search: request }),
      ).toThrow(expect.objectContaining({ code: "INDEX_INVALID_QUERY" }));
  });

  it("requires explicit bounded fusion and refuses incomplete exact ranking", async () => {
    const plan = (ranking: "exact" | "bounded", budget: number) =>
      defineIndex({
        name: "hybrid",
        kind: "hybrid",
        sources: { note: Note },
        query: ({ db }) =>
          db
            .selectFrom("note")
            .select(["note.title", "note.body", "note.x", "note.y"]),
        channels: [
          {
            kind: "text",
            analyzer: "english-v1",
            fields: ["title"],
            weight: 1,
            budget,
          },
          {
            kind: "text",
            analyzer: "english-v1",
            fields: ["body"],
            weight: 1,
            budget,
          },
          {
            kind: "vector",
            model: "tiny",
            dimensions: 2,
            normalization: "none",
            metric: "dot",
            revision: "v1",
            fields: ["x", "y"],
            weight: 1,
            budget,
          },
        ],
        fusion: "rrf-v1",
        constant: 60,
        ranking,
      });
    const exact = plan("exact", 5);
    const input = await rows(exact, {
      note: [
        note("A", "word word word", "word", 0, 1),
        note("B", "word word", "word word", 2, 1),
        note("C", "word", "word word word", 0, 1),
        note("D", "", "", 3, 1),
        note("E", "", "", 1, 1),
      ],
    });
    const channels = [
      { text: "word", mode: "terms" },
      { text: "word", mode: "terms" },
      { vector: [1, 0] },
    ];
    const hits = evaluatePackageIndex(exact, input, { search: { channels } });
    expect(hits[0].documentId).toBe("B");
    expect(hits.ranking).toEqual({
      guarantee: "exact",
      fusion: "rrf-v1",
      depths: [3, 3, 5],
    });
    expect(() =>
      evaluatePackageIndex(plan("exact", 1), input, { search: { channels } }),
    ).toThrow(expect.objectContaining({ code: "INDEX_LIMIT" }));
    const bounded = plan("bounded", 1);
    expect(() =>
      evaluatePackageIndex(bounded, input, { search: { channels } }),
    ).toThrow(expect.objectContaining({ code: "INDEX_INVALID_QUERY" }));
    const limited = evaluatePackageIndex(bounded, input, {
      search: { channels, bounded: true },
    });
    expect(limited[0].documentId).toBe("A");
    expect(limited.ranking).toEqual({
      guarantee: "bounded",
      fusion: "rrf-v1",
      depths: [1, 1, 1],
    });
  });
});
