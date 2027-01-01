import {
  garbageCollect,
  positionalOperations,
  retractedActionIds,
  type BaseReducerVersion,
  type Operation,
} from "@powerhousedao/shared/document-model";
import { type OperationsBinding } from "document-model";
import { describe, expect, it } from "vitest";
import {
  replayHistory,
  type OperationStream,
} from "../../src/indexes/history/replay.js";

const utc = "2026-01-01T00:00:00.000Z";
const origin = ["test", "replica-a", "store-epoch-1", "log-epoch-1"] as const;
const binding: OperationsBinding = {
  kind: "operations",
  documentType: "test/journal",
  version: 1,
  scope: "global",
  history: "effective",
  audience: "finance",
  purpose: "report",
  correction: "replay",
  membership: "current",
  time: "timestampUtcMs",
  events: {
    POST_ENTRY: {
      value: { type: "String", codec: "text-v1", nullable: false },
    },
  },
};
const audit: OperationsBinding = {
  ...binding,
  history: "recorded",
  audience: "audit",
  origin: "owner",
  events: { ...binding.events, NOOP: {}, RETRACT: {} },
};

function event(
  index: number,
  id: string,
  skip = 0,
  actionType = "POST_ENTRY",
  target?: string,
): Operation {
  return {
    id: "operation-" + id,
    index,
    skip,
    timestampUtcMs: utc,
    hash: "state-" + id,
    action: {
      id,
      type: actionType,
      scope: "global",
      timestampUtcMs: utc,
      input: target ? { target } : { value: id, privateData: "not projected" },
    },
  };
}
function stream(
  rows: readonly Operation[],
  protocol: BaseReducerVersion = 3,
): OperationStream {
  return {
    origin,
    documentId: "journal",
    branch: "main",
    protocol,
    operations: rows.map((operation, i) => ({
      operation,
      ordinal: i + 1,
      version: 1,
    })),
  };
}
function values(source: OperationsBinding, data: OperationStream) {
  return replayHistory(source, data)
    .filter((row) => row.projected !== null)
    .map((row) => JSON.parse(row.projected ?? "").value);
}

describe("platform operation history", () => {
  const a = [
    event(0, "A0"),
    event(1, "A1"),
    event(2, "B0", 2),
    event(3, "A0"),
    event(4, "A1"),
    event(5, "B1"),
  ];
  const b = [
    event(0, "B0"),
    event(1, "B1"),
    event(2, "A0", 1),
    event(3, "A1"),
    event(4, "B1"),
  ];
  it.each([1, 2, 3] as const)(
    "keeps all six and five recorded occurrences while converging under protocol %i",
    (protocol) => {
      for (const [i, rows] of [a, b].entries()) {
        const data = stream(rows, protocol);
        const recorded = replayHistory(audit, data);
        const expected = ["B0", "A0", "A1", "B1"];
        expect(garbageCollect(rows).map((row) => row.action.id)).toEqual(
          expected,
        );
        expect(new Set(recorded.map((row) => row.itemId)).size).toBe(
          i === 0 ? 6 : 5,
        );
        expect(
          new Set(recorded.map((row) => row.position.logicalId)).size,
        ).toBe(4);
        expect(recorded.filter((row) => row.projected)).toHaveLength(
          rows.length,
        );
        expect(values(binding, data)).toEqual(expected);
        expect(replayHistory(audit, structuredClone(data))).toEqual(recorded);
        expect(
          new Set(recorded.map((row) => row.position.occurrence)).size,
        ).toBe(rows.length);
      }
      const committed = (rows: Operation[]) =>
        replayHistory(binding, stream(rows, protocol))
          .filter((row) => row.projected !== null)
          .map((row) => row.itemId);
      expect(committed(a)).toEqual(committed(b));
    },
  );

  it("separates occurrence and logical identity across ownership and log resets", () => {
    const data = stream(a);
    const next: OperationStream = {
      ...data,
      origin: ["test", "replica-a", "store-epoch-1", "new-log"],
    };
    const first = replayHistory(audit, data);
    expect(first.map((row) => row.position.logicalId)).toEqual(
      replayHistory(audit, next).map((row) => row.position.logicalId),
    );
    expect(first[0].itemId).not.toBe(replayHistory(audit, next)[0].itemId);
    expect(first[0].position.logicalId).toBe(first[3].position.logicalId);
    expect(first[0].links.correctedBy).toEqual([2]);
    expect(first[2].links.corrects).toEqual([0, 1]);
  });

  it("applies the protocol 2 NOOP chain after reshuffle skips", () => {
    const rows = [
      ...a,
      event(6, "undo1", 1, "NOOP"),
      event(7, "undo2", 1, "NOOP"),
    ];
    expect(values(binding, stream(rows, 2))).toEqual(["B0", "A0"]);
    expect(values(binding, stream([...rows, event(8, "redo1")], 2))).toEqual([
      "B0",
      "A0",
      "redo1",
    ]);
    expect(
      replayHistory(audit, stream(rows, 2)).map((row) => row.disposition),
    ).toEqual([
      "superseded",
      "superseded",
      "applied",
      "applied",
      "superseded",
      "superseded",
      "correction",
      "correction",
    ]);
  });

  it("applies retractions, redo, denied corrections, cycles and late targets before event selection", () => {
    const rows = [
      event(0, "A"),
      event(1, "B"),
      event(2, "undo", 0, "RETRACT", "A"),
    ];
    expect(values(binding, stream(rows))).toEqual(["B"]);
    const redo = event(3, "redo", 0, "RETRACT", "undo");
    expect(values(binding, stream([...rows, redo]))).toEqual(["A", "B"]);
    expect(
      values(binding, stream([...rows, { ...redo, deniedReason: "blocked" }])),
    ).toEqual(["B"]);
    const late = [event(0, "undo", 0, "RETRACT", "late"), event(1, "late")];
    expect(values(binding, stream(late))).toEqual([]);
    const cycle = [
      event(0, "x", 0, "RETRACT", "y"),
      event(1, "y", 0, "RETRACT", "x"),
      event(2, "live"),
    ];
    expect(retractedActionIds(positionalOperations(cycle)).size).toBe(0);
    expect(values(binding, stream(cycle))).toEqual(["live"]);
  });

  it("never persists raw denied or failed input, signer context, or unrelated siblings", () => {
    const data = stream([
      { ...event(0, "denied secret"), deniedReason: "secret verdict" },
      { ...event(1, "failed secret"), error: "secret exception" },
      event(2, "visible"),
    ]);
    expect(values(binding, data)).toEqual(["visible"]);
    const recorded = replayHistory(audit, data);
    expect(recorded.map((row) => row.disposition)).toEqual([
      "denied",
      "failed",
      "applied",
    ]);
    expect(values(audit, data)).toEqual([null, null, "visible"]);
    const payloads = recorded.map((row) => row.projected).join("");
    expect(payloads).not.toMatch(
      /not projected|privateData|secret verdict|secret exception|"value":"(?:denied|failed) secret"/u,
    );
  });

  it("classifies late events by the declared business date with half-open UTC buckets", () => {
    const timed: OperationsBinding = {
      ...binding,
      time: { input: "postedAt" },
      events: {
        POST_ENTRY: {
          postedAt: { type: "DateTime", codec: "datetime-v1", nullable: false },
        },
      },
      bucket: {
        calendar: "iso8601",
        timeZone: "UTC",
        interval: "month",
        bounds: "[)",
        late: "replay",
      },
    };
    const rows = ["2024-03-01T00:00:00Z", "2024-02-29T23:59:59.999Z"].map(
      (postedAt, i) => {
        const entry = event(i, "late-" + i);
        return { ...entry, action: { ...entry.action, input: { postedAt } } };
      },
    );
    const buckets = replayHistory(timed, stream(rows)).map((row) =>
      JSON.parse(row.projected ?? ""),
    );
    expect(buckets[0].bucketStart).toBe("2024-03-01T00:00:00.000Z");
    expect(buckets[1].bucketEnd).toBe(buckets[0].bucketStart);
    expect(buckets[1].bucketStart).toBe("2024-02-01T00:00:00.000Z");
  });

  it("fails closed on holes, invalid skip ranges and unbound operation scopes", () => {
    for (const rows of [
      [event(1, "missing")],
      [event(0, "bad", 1)],
      [event(0, "a"), event(0, "b")],
    ]) {
      expect(() => replayHistory(binding, stream(rows))).toThrow(
        expect.objectContaining({ code: "INDEX_UNAVAILABLE" }),
      );
    }
    const local = event(0, "local");
    local.action.scope = "auth";
    expect(() => replayHistory(binding, stream([local]))).toThrow(
      expect.objectContaining({ code: "INDEX_UNAVAILABLE" }),
    );
  });
});
