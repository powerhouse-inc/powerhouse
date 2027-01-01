import {
  checkIndexSelectorRevision,
  createIndexSelectorExecutor,
  sealIndexSelectorProgram,
  validateIndexSelectorProgram,
  type IndexSelectorExpression,
} from "@powerhousedao/shared/definition/compiler/indexes/selectors/index";
import { expect, it } from "vitest";

const source = {
  id: ["billing/invoice", 1, "byRisk", "select"],
  revision: 1,
  toolchain: "compiler-v1",
  body: ["array", [["literal", "LOW"]]],
} as const;
const program = sealIndexSelectorProgram(source);

it("checks installed bytes and freezes a detached snapshot", () => {
  const manifest = JSON.parse(JSON.stringify(program)) as {
    body: [string, [string, string][]];
  };
  const copy = validateIndexSelectorProgram(manifest, program.artifactDigest);
  manifest.body[1][0][1] = "changed";
  expect(copy).toEqual(program);
  expect(Object.isFrozen(copy)).toBe(true);
  expect(Object.isFrozen(copy.body[1])).toBe(true);
  expect(() => validateIndexSelectorProgram(manifest)).toThrow(/artifact/);
  expect(() => validateIndexSelectorProgram(program, "other")).toThrow(
    /artifact/,
  );
});

it("separates portable program evidence from the exact target artifact", () => {
  const repackaged = sealIndexSelectorProgram({
    ...source,
    toolchain: "compiler-v2",
  });
  const reissued = sealIndexSelectorProgram({ ...source, revision: 2 });
  for (const other of [repackaged, reissued]) {
    expect(other.programDigest).toEqual(program.programDigest);
    expect(other.targetDigest).toEqual(program.targetDigest);
    expect(other.artifactDigest).not.toEqual(program.artifactDigest);
  }
  expect(repackaged.toolchainDigest).not.toEqual(program.toolchainDigest);
  expect(reissued.toolchainDigest).toEqual(program.toolchainDigest);
  expect(() => checkIndexSelectorRevision(repackaged, [program])).not.toThrow();
  expect(() =>
    checkIndexSelectorRevision(repackaged, [program, reissued]),
  ).toThrow(/Rollback/);
  expect(() =>
    checkIndexSelectorRevision(program, [program, reissued]),
  ).not.toThrow();
  expect(() => checkIndexSelectorRevision(program, [reissued])).toThrow(
    /Rollback/,
  );
  expect(() =>
    checkIndexSelectorRevision(program, [
      { ...program, artifactDigest: "unapproved" },
    ]),
  ).toThrow(/same target/);
});

it("refuses changing semantics at an accepted revision, including retired IDs", () => {
  const changed = sealIndexSelectorProgram({
    ...source,
    body: ["literal", null],
  });
  const next = sealIndexSelectorProgram({ ...changed, revision: 2 });
  expect(() => checkIndexSelectorRevision(changed, [program, next])).toThrow(
    /revision/,
  );
  expect(() => checkIndexSelectorRevision(next, [program])).not.toThrow();
  expect(() => createIndexSelectorExecutor([changed, program])).toThrow(
    /Conflicting/,
  );
  expect(() =>
    createIndexSelectorExecutor([program, program, next]),
  ).not.toThrow();
});

it.each([
  "runtime",
  "decoder",
  "formatVersion",
  "revision",
  "body",
  "toolchain",
  "target",
  "targetDigest",
  "artifactDigest",
  "programDigest",
  "toolchainDigest",
  "extra",
])("rejects altered %s", (field) => {
  expect(() =>
    validateIndexSelectorProgram({ ...program, [field]: "changed" }),
  ).toThrow();
});

it("validates dead branches, slots, shapes, arity and static limits on load", () => {
  let called = false;
  const getter = Object.defineProperty({}, "body", {
    enumerable: true,
    get() {
      called = true;
    },
  });
  const cycle: unknown[] = [];
  cycle.push(cycle);
  const invalid: unknown[] = [
    ["if", ["literal", true], ["literal", null], ["call", "fetch", []]],
    ["call", "String", []],
    ["call", "toString", []],
    ["slot", 1],
    ["bind", [["slot", 1]], ["slot", 0]],
    ["literal", {}],
    ["literal", 0, false],
    ["array", Array(1)],
    [
      "object",
      [
        ["name", ["literal", 1]],
        ["name", ["literal", 2]],
      ],
    ],
    ["unary", "delete", ["slot", 0]],
    ["iterate", "map", ["slot", 0], ["slot", 4]],
    ["array", Array.from({ length: 4096 }, () => ["missing"])],
    ["literal", "x".repeat(256 * 1024)],
    ["literal", NaN],
    ["literal", undefined],
    ["literal", "\ud800"],
    cycle,
    getter,
    () => 0,
  ];
  for (const body of invalid) {
    expect(() =>
      sealIndexSelectorProgram({
        ...source,
        body: body as IndexSelectorExpression,
      }),
    ).toThrow();
  }
  expect(called).toBe(false);
});
