import { sealIndexPlan } from "@powerhousedao/shared/definition/compiler/indexes/contract";
import {
  createIndexSelectorExecutor,
  sealIndexSelectorProgram,
  type IndexSelectorExpression as Expr,
  type IndexSelectorLimits,
} from "@powerhousedao/shared/definition/compiler/indexes/selectors/index";
import { expect, it } from "vitest";

const handle = sealIndexPlan({
  source: "model",
  formatVersion: 1,
  documentType: "billing/invoice",
  version: 1,
  name: "byRisk",
  kind: "ordered",
  mode: "document",
  scope: "global",
  dependencies: [],
  include: {},
  key: [
    {
      type: "String",
      codec: "text-v1",
      nullable: false,
      direction: "asc",
      nulls: "skip",
    },
  ],
});
const data: Expr = ["get", ["slot", 0], ["literal", "data"]];
const lookup = (name: string): Expr => ["get", data, ["literal", name]];

function fixture(body: Expr = data, limits?: IndexSelectorLimits) {
  const program = sealIndexSelectorProgram({
    id: [handle.documentType, handle.version, handle.name, "select"],
    revision: 1,
    toolchain: "test",
    body,
  });
  const execute = createIndexSelectorExecutor([program], limits);
  const selector = {
    id: program.id,
    revision: 1,
    runtime: 1,
    decoder: 1,
    inputs: { data: ["state", "global", "data"] },
    programDigest: program.programDigest,
    signature: { bindings: [], types: {} },
  } as const;
  return {
    selector,
    execute,
    run: (value: unknown, signal?: AbortSignal) =>
      execute({ handle, selector, input: { data: value }, signal }),
  };
}

it("decodes a fresh graph in array-index then UTF-8 property order across schedules", async () => {
  const { run } = fixture(["call", "Object.keys", [data]]);
  const keys = [
    "100",
    "2",
    "01",
    "b",
    "a",
    "😀",
    "\ue000",
    "then",
    "toOperationNode",
  ];
  const forward = Object.fromEntries(keys.map((key) => [key, 0]));
  const reversed = Object.fromEntries(keys.reverse().map((key) => [key, 0]));
  const expected = [
    "2",
    "100",
    "01",
    "a",
    "b",
    "then",
    "toOperationNode",
    "\ue000",
    "😀",
  ];
  await expect(
    Promise.all([
      run(forward),
      run(reversed),
      run(JSON.parse(JSON.stringify(forward))),
    ]),
  ).resolves.toEqual([expected, expected, expected]);
});

it("keeps absence, null, falsy values and multiplicity distinct and hides object sharing", async () => {
  const shared = {
    empty: "",
    zero: -0,
    optional: null,
    enabled: false,
    name: "x\ud800",
  };
  const value = {
    left: shared,
    right: shared,
    list: [2, 2, null, 0, false, ""],
  };
  const decoded = (await fixture().run(value)) as typeof value;
  expect(decoded).toEqual({
    ...value,
    left: { ...shared, zero: 0, name: "x\ufffd" },
    right: { ...shared, zero: 0, name: "x\ufffd" },
  });
  expect(Object.getPrototypeOf(decoded.left)).toBeNull();
  expect(Object.isFrozen(decoded.left)).toBe(true);
  expect(Object.isFrozen(decoded.list)).toBe(true);
  expect(decoded.left).not.toBe(decoded.right);
  expect(Object.isFrozen(shared)).toBe(false);
  const { run } = fixture([
    "array",
    [
      ["binary", "===", lookup("left"), lookup("right")],
      ["call", "Object.hasOwn", [lookup("left"), ["literal", "optional"]]],
      ["call", "Object.hasOwn", [lookup("left"), ["literal", "absent"]]],
      ["unary", "typeof", lookup("toString")],
    ],
  ]);
  await expect(run(value)).resolves.toEqual([false, true, false, "undefined"]);
});

it("rejects malformed input without invoking getters, even for an unused field", async () => {
  const { run } = fixture(["literal", null]);
  let accessed = false;
  const cycle: Record<string, unknown> = {};
  cycle.self = cycle;
  const values = [
    {
      get key() {
        accessed = true;
        return 2;
      },
    },
    { member: undefined },
    { [Symbol()]: 1 },
    { a: Infinity },
    NaN,
    2n,
    Object.defineProperty({}, "secret", { value: 1 }),
    new Date(0),
    Object.assign([1], { extra: 0 }),
    Array(1),
    cycle,
    { "\ud800": 1, "\ufffd": 2 },
    { f: () => 0 },
  ];
  for (const value of values)
    await expect(run(value)).rejects.toMatchObject({
      code: "PH-DM-INDEX-INPUT",
    });
  expect(accessed).toBe(false);
});

it("restricts named and whole-root projections, including metadata", async () => {
  const { selector, execute } = fixture(["literal", null]);
  const invalid = { code: "PH-DM-INDEX-INPUT" };
  for (const input of [{}, { data: 1, other: 2 }])
    await expect(execute({ handle, selector, input })).rejects.toMatchObject(
      invalid,
    );
  const roots = {
    ...selector,
    inputs: undefined,
    reads: ["header", "state.document"],
  };
  const input = { header: { name: "ok" }, state: { document: { version: 1 } } };
  await expect(execute({ handle, selector: roots, input })).resolves.toBeNull();
  for (const value of [
    { ...input, header: { name: "ok", secret: "hidden" } },
    { ...input, state: { document: { version: 1, auth: "hidden" } } },
    { ...input, state: { ...input.state, local: {} } },
    { ...input, history: [] },
  ])
    await expect(
      execute({ handle, selector: roots, input: value }),
    ).rejects.toMatchObject(invalid);
});

it("requires an installed, matching selector ID, digest and revision", async () => {
  const { selector, execute } = fixture();
  const input = { data: "ok" };
  await expect(
    execute({ selector, handle: { ...handle, version: 2 }, input }),
  ).rejects.toMatchObject({ code: "PH-DM-INDEX-REVISION" });
  for (const change of [
    { programDigest: "wrong" },
    { programDigest: undefined },
    { revision: 2 },
    { id: ["different", 1, "byRisk", "select"] as const },
  ]) {
    await expect(
      execute({ handle, selector: { ...selector, ...change }, input }),
    ).rejects.toThrow();
  }
  await expect(
    createIndexSelectorExecutor([])({ handle, selector, input }),
  ).rejects.toMatchObject({ code: "PH-DM-INDEX-CAPABILITY" });
});

it("checks the complete plan binding across structured transfers and installed revisions", async () => {
  const { selector, execute } = fixture();
  const input = { data: "ok" };
  const copy = structuredClone(selector);
  const bound = { ...handle, selector: copy };
  await expect(execute({ selector, handle: bound, input })).resolves.toBe("ok");
  const stale = { ...bound, selector: { ...copy, revision: 2 } };
  await expect(
    execute({ selector, handle: stale, input }),
  ).rejects.toMatchObject({
    code: "PH-DM-INDEX-REVISION",
  });
  const other = {
    ...bound,
    selector: { ...copy, inputs: { other: ["header", "name"] } },
  };
  await expect(
    execute({ selector, handle: other, input }),
  ).rejects.toMatchObject({
    code: "PH-DM-INDEX-REVISION",
  });
});

it("bounds traversal before copying an oversized array and charges long repeated comparisons", async () => {
  const limit = { code: "PH-DM-INDEX-LIMIT" };
  await expect(fixture().run(Array(2 ** 30))).rejects.toMatchObject(limit);
  const lookupList: Expr = ["iterate", "map", lookup("items"), lookup("text")];
  const { run } = fixture(
    ["call", "includes", [lookupList, lookup("needle")]],
    {
      instructions: 2000,
    },
  );
  const text = "x".repeat(8192);
  const items = Array(100).fill(0);
  await expect(
    run({ items, text, needle: text.slice(1) + "y" }),
  ).rejects.toMatchObject(limit);
  await expect(run({ items, text, needle: text })).resolves.toBe(true);
});

it("checks exact encoded input and output sizes and constrains working memory and instructions separately", async () => {
  const limit = { code: "PH-DM-INDEX-LIMIT" };
  const value = 'a"\n😀';
  const size = (v: unknown) =>
    new TextEncoder().encode(JSON.stringify(v)).length;
  const inputBytes = size({ data: value });
  const outputBytes = size(value);
  await expect(
    fixture(data, { inputBytes, outputBytes }).run(value),
  ).resolves.toEqual(value);
  for (const limits of [
    { inputBytes: inputBytes - 1 },
    { outputBytes: outputBytes - 1 },
    { instructions: 1 },
    { bytes: 8 },
  ]) {
    await expect(fixture(data, limits).run(value)).rejects.toMatchObject(limit);
  }
  expect(() => fixture(data, { programBytes: 16 })).toThrow(/budget/);
  for (const instructions of [-1, 1.5, Infinity, NaN])
    expect(() => fixture(data, { instructions })).toThrow(/budget/);
});

it("charges intermediate work before publishing a partial result", async () => {
  const expand: Expr = ["iterate", "flatMap", data, data];
  const rows = Array.from({ length: 100 }, (_, i) => i);
  for (const limits of [
    { instructions: 2000 },
    { bytes: 10_000 },
    { outputBytes: 50 },
  ]) {
    const { run } = fixture(expand, limits);
    await expect(run(rows)).rejects.toMatchObject({
      code: "PH-DM-INDEX-LIMIT",
    });
    await expect(run([1, 2])).resolves.toEqual([1, 2, 1, 2]);
  }
  const concat: Expr = ["call", "join", [data, ["literal", "x".repeat(1024)]]];
  await expect(
    fixture(concat, { bytes: 8000 }).run(rows),
  ).rejects.toMatchObject({ code: "PH-DM-INDEX-LIMIT" });
});

it("short-circuits unevaluated failures, withholds exceptions and reuses no invocation state", async () => {
  const { run } = fixture([
    "if",
    data,
    ["array", [["binary", "/", ["literal", 1], ["literal", 0]]]],
    ["literal", null],
  ]);
  await expect(run(true)).rejects.toMatchObject({
    code: "PH-DM-INDEX-SELECTOR",
  });
  await expect(run(false)).resolves.toBeNull();
  await expect(fixture(["array", [["missing"]]]).run(0)).rejects.toMatchObject({
    code: "PH-DM-INDEX-SELECTOR",
  });
});

it("yields to cancellation and never returns a prefix", async () => {
  const { run } = fixture(["iterate", "map", data, ["slot", 1]]);
  const controller = new AbortController();
  const interrupted = run(Array(5000).fill(1), controller.signal);
  setTimeout(() => controller.abort(), 0);
  await expect(interrupted).rejects.toMatchObject({ name: "AbortError" });
  await expect(run([], controller.signal)).rejects.toMatchObject({
    name: "AbortError",
  });
  await expect(run([3, 1, 2])).resolves.toEqual([3, 1, 2]);
});
