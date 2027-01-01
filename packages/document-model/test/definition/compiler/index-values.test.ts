import { describe, expect, it } from "vitest";
import {
  compareIndexValues,
  normalizeIndexScalar,
  encodeIndexKey,
} from "@powerhousedao/shared/definition/compiler/indexes/values";
import type {
  IndexKeyField,
  IndexScalar,
} from "@powerhousedao/shared/definition/compiler/indexes/contract";

const domains: [string, readonly IndexScalar[]][] = [
  ["text-v1", ["", "\0", "\0\0", "\0a", "a", "a\0", "aa", "é", "～", "😀"]],
  ["int-v1", [-2147483648, -20, -1, 0, 1, 100, 2147483647]],
  [
    "float-v1",
    [
      -Number.MAX_VALUE,
      -56,
      -Number.MIN_VALUE,
      0,
      Number.MIN_VALUE,
      0.1,
      0.1 + 0.2,
      Number.MAX_VALUE,
    ],
  ],
  ["enum-v1", ["LOW", "HIGHER"]],
  ["boolean-v1", [false, true]],
  [
    "datetime-v1",
    [
      "2024-02-29T05:59:59.9999999Z",
      "2024-02-29T06:00:00Z",
      "2024-02-29T06:00:00.0000001Z",
      "2024-02-29T06:00:00.1001Z",
      "2024-02-29T06:00:00.11Z",
    ],
  ],
  [
    "bigint-v1",
    [
      "-9007199254740993",
      "-100",
      "-11",
      "-9",
      "-1",
      "0",
      "1",
      "10",
      "9007199254740993",
    ],
  ],
  ["decimal-v1", ["-100.50", "-10.00", "-0.01", "0.00", "0.01", "10.00"]],
];
function field(codec: string): IndexKeyField {
  return {
    codec,
    type: codec,
    direction: "asc",
    nulls: "first",
    nullable: true,
    precision: 6,
    scale: 2,
    enumValues: ["HIGHER", "LOW"],
    enumOrder: ["LOW", "HIGHER"],
  };
}
describe("portable index keys", () => {
  it.each(domains)(
    "orders %s independently of direction and null placement",
    (codec, values) => {
      const input = [...values, null].reverse();
      expect(
        input.toSorted((a, b) => compareIndexValues(field(codec), a, b)),
      ).toEqual([null, ...values]);
      for (const direction of ["asc", "desc"] as const)
        for (const nulls of ["first", "last"] as const) {
          const component = { ...field(codec), direction, nulls };
          const ordered =
            direction === "asc" ? [...values] : [...values].reverse();
          const expected =
            nulls === "first" ? [null, ...ordered] : [...ordered, null];
          const storage = input.map((value) => ({
            value,
            bytes: encodeIndexKey([component], [value]),
          }));
          expect(
            storage
              .toSorted((a, b) => Buffer.compare(a.bytes, b.bytes))
              .map((e) => e.value),
          ).toEqual(expected);
        }
    },
  );
  it("preserves ties, embedded separators, and tuples with a common prefix", () => {
    const text = field("text-v1");
    const tuples = [
      ["a", "\0"],
      ["a", "|b"],
      ["a\0", ""],
      ["a|", "b"],
    ];
    const order = tuples.map((t) => encodeIndexKey([text, text], t));
    expect(new Set(order.map((o) => Buffer.from(o).toString("hex"))).size).toBe(
      4,
    );
    expect([...order].reverse().sort((a, b) => Buffer.compare(a, b))).toEqual(
      order,
    );
    expect(encodeIndexKey([text], ["a"])).toEqual(
      order[0].slice(0, encodeIndexKey([text], ["a"]).length),
    );
  });
  it("normalizes signed zero and exact UTC values", () => {
    expect(normalizeIndexScalar(field("float-v1"), -0)).toBe(0);
    expect(
      normalizeIndexScalar(field("date-v1"), "2025-09-01T00:00:00.000Z"),
    ).toBe("2025-09-01T00:00:00Z");
    expect(() =>
      normalizeIndexScalar(field("date-v1"), "2025-09-01T00:00Z"),
    ).toThrow();
  });
  it.each([
    ["float-v1", Infinity],
    ["int-v1", 2147483648],
    ["int-v1", 1.1],
    ["text-v1", "\ud800"],
    ["boolean-v1", "false"],
    ["enum-v1", "HIGH"],
    ["date-v1", "2024-01-01"],
    ["datetime-v1", "2023-02-29T23:59:59Z"],
    ["bigint-v1", "-0"],
    ["decimal-v1", "2.1"],
    ["decimal-v1", "-0.00"],
    ["decimal-v1", "10000.00"],
  ])("rejects invalid %s %o", (codec, value) => {
    expect(() => normalizeIndexScalar(field(String(codec)), value)).toThrow();
  });
});

it("normalizes invalid date codec failures", () => {
  for (const codec of ["day-v1", "date-v1", "datetime-v1"] as const) {
    expect(() =>
      normalizeIndexScalar(
        { type: "Date", codec, nullable: false },
        "2025-09-01T00:00Z",
      ),
    ).toThrow(TypeError);
  }
});
