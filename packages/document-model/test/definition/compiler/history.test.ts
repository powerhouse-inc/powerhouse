import {
  defineDocumentModel,
  defineIndex,
  externalFacts,
  historyBucketBounds,
  materialize,
  normalizeHistoryCut,
  normalizeIndexQuery,
  operations,
  ph,
  sealIndexPlan,
  type HistoryCut,
  type IndexArgsOf,
  type IndexHitOf,
  type IndexKeyOf,
  type IndexOptions,
} from "@powerhousedao/shared/definition";
import { validatePackageIndex } from "@powerhousedao/shared/definition/compiler/indexes/relations/index";
import { describe, expect, expectTypeOf, it } from "vitest";

const journal = defineDocumentModel({
  name: "Journal",
  id: "test/journal",
  description: "",
  author: { name: "Test" },
  extension: "jrnl",
  version: 1,
  scopes: {
    global: {
      schema: ph.object("JournalState", {
        fields: { title: ph.String({ required: true }) },
      }),
      initialValue: { title: "" },
    },
  },
});
const entries = journal.module("entries", {
  operations: ({ global }) => ({
    postEntry: global({
      input: {
        title: ph.String({ required: true }),
        units: ph.Int({ required: true }),
        when: ph.DateTime({ required: true }),
        password: ph.String(),
      },
      reduce(state, input) {
        state.title = input.title;
      },
    }),
    renameEntry: global({
      input: { title: ph.String({ required: true }) },
      reduce(state, input) {
        state.title = input.title;
      },
    }),
  }),
});
const Journal = materialize(journal.version({ modules: [entries] }));
const declaration = {
  source: "operations",
  model: Journal,
  scope: "global",
  history: "effective",
  membership: "current",
  purpose: "report",
  audience: "finance",
  correction: "replay",
  time: "timestampUtcMs",
  events: { POST_ENTRY: ["units", "title"] },
} as const;
const effective = defineIndex({
  name: "effective",
  sources: { e: operations(declaration) },
  query: ({ db }) =>
    db.selectFrom("e").select(["e.units", "e.title", "e.eventTime"]),
  key: ["units"],
});
const recorded = defineIndex({
  name: "audit",
  sources: {
    e: operations({
      ...declaration,
      history: "recorded",
      origin: "ledger",
      audience: "audit",
      events: { ...declaration.events, RETRACT: [] },
    }),
  },
  query: ({ db }) =>
    db
      .selectFrom("e")
      .select([
        "e.units",
        "e.position",
        "e.correctedBy",
        "e.origin",
        "e.disposition",
      ]),
  key: ["position"],
});
const snapshot = { kind: "snapshot", snapshot: "approved" } as const;

describe("history and external source declarations", () => {
  it("infers exact event fields, occurrence identity and mandatory cuts", () => {
    expectTypeOf<IndexKeyOf<typeof effective>>().toEqualTypeOf<
      readonly [number]
    >();
    expectTypeOf<
      IndexHitOf<typeof effective>["itemId"]
    >().toEqualTypeOf<string>();
    expectTypeOf<IndexHitOf<typeof effective>["value"]>().toEqualTypeOf<{
      title: string;
      eventTime: string;
    }>();
    expectTypeOf<IndexHitOf<typeof recorded>["value"]["units"]>().toEqualTypeOf<
      number | null
    >();
    expectTypeOf<
      IndexHitOf<typeof recorded>["value"]["correctedBy"]
    >().toEqualTypeOf<string | null>();
    expectTypeOf<
      IndexArgsOf<typeof effective>["cut"]
    >().toEqualTypeOf<HistoryCut>();
    expectTypeOf<Record<never, never>>().not.toExtend<
      IndexOptions<typeof recorded>
    >();
    expect(effective).toMatchObject({
      source: "package",
      requiresComplete: true,
      requiresStrict: true,
      dependencies: [
        {
          kind: "operations",
          documentType: "test/journal",
          version: 1,
          alias: "e",
          audiences: ["finance"],
        },
      ],
    });
    validatePackageIndex(structuredClone(effective), [Journal]);
    validatePackageIndex(structuredClone(recorded), [Journal]);
    expect(normalizeIndexQuery(recorded, { cut: snapshot })).toMatchObject({
      cut: snapshot,
      consistency: "complete",
    });
    expect(() => normalizeIndexQuery(effective, {})).toThrow(
      expect.objectContaining({ code: "INDEX_UNAVAILABLE" }),
    );
  });

  it("pins named calendar rules in the plan and checks them on import", () => {
    const report = (timeZone: string) =>
      defineIndex({
        name: "days",
        sources: {
          e: operations({
            ...declaration,
            bucket: {
              calendar: "iso8601",
              timeZone,
              interval: "day",
              bounds: "[)",
              late: "replay",
            },
          }),
        },
        query: ({ db }) =>
          db.selectFrom("e").select(["e.bucketStart", "e.bucketEnd"]),
        key: ["bucketStart"],
      });
    const days = report("America/New_York");
    expect(report("UTC").planDigest).not.toBe(days.planDigest);
    expect(() => report("Mars/Olympus")).toThrow(/time zone/);
    const fresh = structuredClone(days);
    validatePackageIndex(fresh, [Journal]);
    const { planDigest: _, ...plan } = fresh;
    const binding = plan.sources.e[0];
    if (binding.kind !== "operations" || !binding.bucket)
      throw new Error("expected operations");
    const { timeZoneDatabase, ...bucket } = binding.bucket;
    expect(timeZoneDatabase).toMatch(/^iana-/);
    for (const stale of [bucket, { ...bucket, timeZoneDatabase: "unknown" }]) {
      const changed = sealIndexPlan({
        ...plan,
        sources: { e: [{ ...binding, bucket: stale }] },
      });
      expect(() => validatePackageIndex(changed, [Journal])).toThrow(
        /time.zone/i,
      );
    }
  });

  it.each([
    [
      "America/New_York",
      "hour",
      "2024-11-03T05:59:59.999999999Z",
      "2024-11-03T05:00:00.000Z",
      "2024-11-03T06:00:00.000Z",
    ],
    [
      "America/New_York",
      "hour",
      "2024-11-03T06:00:00Z",
      "2024-11-03T06:00:00.000Z",
      "2024-11-03T07:00:00.000Z",
    ],
    [
      "America/New_York",
      "day",
      "2024-11-03T06:00:00Z",
      "2024-11-03T04:00:00.000Z",
      "2024-11-04T05:00:00.000Z",
    ],
    [
      "America/New_York",
      "day",
      "2024-03-10T16:00:00Z",
      "2024-03-10T05:00:00.000Z",
      "2024-03-11T04:00:00.000Z",
    ],
    [
      "Australia/Lord_Howe",
      "hour",
      "2024-04-06T15:00:00Z",
      "2024-04-06T15:00:00.000Z",
      "2024-04-06T15:30:00.000Z",
    ],
    [
      "Pacific/Apia",
      "day",
      "2011-12-30T10:00:00Z",
      "2011-12-30T10:00:00.000Z",
      "2011-12-31T10:00:00.000Z",
    ],
    [
      "Asia/Kathmandu",
      "month",
      "2024-02-29T18:15:00Z",
      "2024-02-29T18:15:00.000Z",
      "2024-03-31T18:15:00.000Z",
    ],
    [
      "Europe/Berlin",
      "year",
      "2400-06-01T00:00:00Z",
      "2399-12-31T23:00:00.000Z",
      "2400-12-31T23:00:00.000Z",
    ],
    [
      "UTC",
      "day",
      "0000-01-01T00:00:00Z",
      "0000-01-01T00:00:00.000Z",
      "0000-01-02T00:00:00.000Z",
    ],
  ] as const)(
    "uses the civil interval in %s for %s containing %s",
    (timeZone, interval, stamp, bucketStart, bucketEnd) => {
      const source = operations({
        ...declaration,
        bucket: {
          calendar: "iso8601",
          timeZone,
          interval,
          bounds: "[)",
          late: "replay",
        },
      });
      const binding = source.bindings[0];
      if (binding.kind !== "operations" || !binding.bucket)
        throw new Error("expected operations");
      expect(historyBucketBounds(stamp, binding.bucket)).toEqual({
        bucketStart,
        bucketEnd,
      });
      expect(historyBucketBounds(bucketStart, binding.bucket)).toEqual({
        bucketStart,
        bucketEnd,
      });
      expect(historyBucketBounds(bucketEnd, binding.bucket).bucketStart).toBe(
        bucketEnd,
      );
    },
  );

  it("lets a reader build the same range from declaration options and rejects invalid instants", () => {
    const bucket = {
      calendar: "iso8601",
      timeZone: "America/New_York",
      interval: "day",
      bounds: "[)",
      late: "replay",
    } as const;
    expect(historyBucketBounds("2024-11-03T12:00:00Z", bucket)).toEqual({
      bucketStart: "2024-11-03T04:00:00.000Z",
      bucketEnd: "2024-11-04T05:00:00.000Z",
    });
    expect(() => historyBucketBounds("2024-11-03", bucket)).toThrow();
    expect(() =>
      historyBucketBounds("2024-11-03T12:00:00Z", {
        ...bucket,
        timeZone: "unknown",
      }),
    ).toThrow(/time zone/);
    expect(() => historyBucketBounds("9999-12-31T23:59:59Z", bucket)).toThrow(
      /year range/,
    );
  });

  it("retains event-time buckets and nullable fields across classes", () => {
    const changes = defineIndex({
      name: "changes",
      sources: {
        e: operations({
          ...declaration,
          events: { ...declaration.events, RENAME_ENTRY: ["title"] },
          bucket: {
            calendar: "iso8601",
            timeZone: "UTC",
            interval: "day",
            bounds: "[)",
            late: "replay",
          },
        }),
      },
      query: ({ db }) =>
        db
          .selectFrom("e")
          .select(["e.title", "e.units", "e.bucketStart", "e.bucketEnd"]),
      key: ["bucketStart"],
    });
    expectTypeOf<IndexHitOf<typeof changes>["value"]["units"]>().toEqualTypeOf<
      number | null
    >();
    expect(changes.include.units.nullable).toBe(true);
    expect(changes.key[0].codec).toBe("datetime-v1");
    expect(() =>
      operations({
        ...declaration,
        time: { input: "when" },
        events: { POST_ENTRY: ["when"] },
      }),
    ).not.toThrow();
  });

  it("rejects invalid cuts, duplicate coordinates, undeclared aliases and grand totals without evidence", () => {
    const stream = {
      source: "e",
      documentId: "record-1",
      branch: "main",
      scope: "global",
      through: 1,
      evidence: "signed",
    };
    expect(
      normalizeHistoryCut(effective, { kind: "streams", streams: [stream] }),
    ).toEqual({ kind: "streams", streams: [stream] });
    for (const cut of [
      3,
      null,
      { kind: "streams", streams: [] },
      { kind: "snapshot", snapshot: "" },
      { kind: "snapshot", snapshot: "x", revision: 1 },
      { kind: "streams", streams: [stream, stream] },
      { kind: "streams", streams: [{ ...stream, through: 0.1 }] },
      { kind: "streams", streams: [{ ...stream, source: "unknown" }] },
      { kind: "streams", streams: [{ ...stream, evidence: "" }] },
      { kind: "streams", streams: [{ ...stream, scope: "local" }] },
      { kind: "streams", streams: [{ ...stream, documentId: " deferred " }] },
      { kind: "snapshot", snapshot: " signed " },
    ]) {
      expect(() => normalizeHistoryCut(effective, cut)).toThrow(
        expect.objectContaining({ code: "INDEX_INVALID_QUERY" }),
      );
    }
  });

  it("refuses undeclared operations, secrets, unapproved metadata and incomplete adapter contracts", () => {
    const declare = operations as (declaration: unknown) => unknown;
    for (const extra of [
      { scope: "auth" },
      { purpose: " " },
      { audience: "" },
      { history: "recorded" },
      { origin: "unused" },
      { events: {} },
      { time: { input: "title" } },
      { time: { input: "when" } },
      { events: { POST_ENTRY: ["unknown"] } },
      { events: { POST_ENTRY: ["password"] } },
      { events: { RETRACT: ["target"] } },
      { events: { SET_NAME: ["name"] } },
      { correction: "append" },
      { events: { POST_ENTRY: ["units", "units"] } },
      { events: { NOT_A_DOMAIN_OPERATION: [] } },
      { membership: "clock" },
      { bucket: { interval: "year" } },
    ])
      expect(() => declare({ ...declaration, ...extra })).toThrow();
    const facts = {
      source: "external",
      model: Journal,
      version: 1,
      purpose: "report",
      adapter: "rates",
      audience: "finance",
      fields: { rate: ph.Int({ required: true }) },
    } as const;
    const rates = defineIndex({
      name: "rates",
      sources: { r: externalFacts(facts) },
      query: ({ db }) => db.selectFrom("r").select("r.rate"),
      key: ["rate"],
    });
    expectTypeOf<IndexKeyOf<typeof rates>>().toEqualTypeOf<readonly [number]>();
    expectTypeOf<
      IndexArgsOf<typeof rates>["cut"]
    >().toEqualTypeOf<HistoryCut>();
    expect(() => externalFacts({ ...facts, adapter: "" })).toThrow();
    expect(() => externalFacts({ ...facts, version: 0 })).toThrow();
    for (const name of [
      "secret",
      "client_secret",
      "auth_state",
      "access_token",
      "private_key",
    ]) {
      expect(() =>
        externalFacts({ ...facts, fields: { [name]: ph.String() } }),
      ).toThrow();
    }
    expect(() => externalFacts({ ...facts, fields: {} })).toThrow();
  });

  it("binds the exact event schema and disclosure purpose into the portable digest", () => {
    const fresh = structuredClone(effective);
    validatePackageIndex(fresh, [Journal]);
    const { planDigest: _, ...plan } = fresh;
    const binding = plan.sources.e[0];
    if (binding.kind !== "operations") throw new Error("expected operations");
    const changed = {
      ...binding,
      events: {
        POST_ENTRY: {
          ...binding.events.POST_ENTRY,
          units: { type: "String", codec: "text-v1", nullable: false },
        },
      },
    };
    const tampered = sealIndexPlan({ ...plan, sources: { e: [changed] } });
    expect(() => validatePackageIndex(tampered, [Journal])).toThrow();
    expect(() => validatePackageIndex(effective, [])).toThrow();
    const another = defineIndex({
      name: "effective",
      sources: {
        e: operations({ ...declaration, purpose: "separate-purpose" }),
      },
      query: ({ db }) =>
        db.selectFrom("e").select(["e.units", "e.title", "e.eventTime"]),
      key: ["units"],
    });
    expect(another.planDigest).not.toBe(effective.planDigest);
  });
});
