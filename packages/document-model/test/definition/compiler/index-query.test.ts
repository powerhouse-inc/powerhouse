import { describe, expect, it } from "vitest";
import {
  bindPackageIndex,
  sealIndexPlan,
  verifyIndexDigest,
} from "@powerhousedao/shared/definition/compiler/indexes/contract";
import type {
  IndexAccessArgs,
  IndexHandle,
} from "@powerhousedao/shared/definition/compiler/indexes/contract";
import {
  normalizeIndexQuery,
  matchesIndexQuery,
} from "@powerhousedao/shared/definition/compiler/indexes/query";
import {
  IndexQueryError,
  isIndexError,
} from "@powerhousedao/shared/definition/compiler/indexes/errors";

const definition = {
  formatVersion: 1,
  name: "byLevel",
  kind: "ordered",
  mode: "document",
  scope: "global",
  dependencies: [
    {
      alias: "doc",
      documentType: "example",
      version: 1,
      paths: [["state", "global", "level"]],
    },
  ],
  key: [
    {
      type: "Risk",
      codec: "enum-v1",
      enumOrder: ["LOW", "HIGHER"],
      enumValues: ["HIGHER", "LOW"],
      nullable: false,
      direction: "asc",
      nulls: "skip",
    },
    {
      type: "Int",
      codec: "int-v1",
      nullable: true,
      direction: "desc",
      nulls: "first",
    },
  ],
  include: {},
} as const;
const base = sealIndexPlan({
  ...definition,
  source: "model",
  documentType: "example",
  version: 1,
});

describe("declared index request", () => {
  it("binds exact digests to a package owner", () => {
    expect(verifyIndexDigest({ ...base, name: "changed" })).toBe(false);
    expect(Object.isFrozen(base.key[0])).toBe(true);
    const pkg = sealIndexPlan({ ...definition, source: "package" });
    const bound = bindPackageIndex("demo", pkg);
    expect(verifyIndexDigest(bound)).toBe(true);
    expect(
      sealIndexPlan({ ...definition, source: "package", packageName: "demo" }),
    ).toEqual(bound);
    expect(bound.planDigest).toBe(pkg.planDigest);
    expect(() => bindPackageIndex("new", bound)).toThrow();
  });
  it("preserves each optional folder slot in a mixed request", () => {
    type Slots = IndexAccessArgs<{
      scope: "drive";
      sources: {
        payer: { drive: "payerDrive"; folder: "payerFolder" };
        payee: { drive: "payeeDrive" };
      };
    }>;
    const args: Slots = {
      driveId: "d",
      payerDrive: "x",
      payeeDrive: "y",
      payerFolder: "f",
    };
    expect(args.payerFolder).toBe("f");
  });
  it("budgets query data independently from page controls and opaque continuations", () => {
    const limits = { maxQueryBytes: 2 };
    const cursor = "9de7dc3d-3010-4216-abd7-38cc6902f252";
    const options = {
      limit: 1,
      timeoutMs: 1000,
      consistency: "complete",
      direction: "desc",
      snapshot: true,
      failOnProjectionError: true,
      cursor,
    };
    expect(normalizeIndexQuery(base, options, limits)).toMatchObject(options);
    for (const data of [
      { branch: "main" },
      { prefix: ["LOW"] },
      { params: {} },
      { cursor: "x".repeat(257) },
    ]) {
      expect(() =>
        normalizeIndexQuery(base, { ...options, ...data }, limits),
      ).toThrow(IndexQueryError);
    }
    const branch = { branch: "ç" };
    const bytes = new TextEncoder().encode(JSON.stringify(branch)).length;
    expect(
      normalizeIndexQuery(
        base,
        { ...options, ...branch },
        { maxQueryBytes: bytes },
      ),
    ).toMatchObject(branch);
    expect(() =>
      normalizeIndexQuery(base, branch, { maxQueryBytes: bytes - 1 }),
    ).toThrow(IndexQueryError);
  });
  it("omits undefined options while preserving required parameters and array members", () => {
    expect(
      normalizeIndexQuery(base, {
        cursor: undefined,
        limit: undefined,
        signal: new AbortController().signal,
      }),
    ).toEqual(normalizeIndexQuery(base));
    expect(
      normalizeIndexQuery(base, {
        prefix: ["LOW"],
        range: { gte: 1, lt: undefined },
      }).range,
    ).toEqual({ gte: 1 });
    expect(() => normalizeIndexQuery(base, { prefix: [undefined] })).toThrow(
      IndexQueryError,
    );
    expect(() =>
      normalizeIndexQuery(
        { ...base, requiresStrict: true },
        { failOnProjectionError: false },
      ),
    ).toThrow(IndexQueryError);
    expect(() =>
      normalizeIndexQuery(base, {
        snapshot: true,
        failOnProjectionError: false,
      }),
    ).toThrow(IndexQueryError);
    const parameterized = {
      ...base,
      parameters: {
        level: { ...base.key[0], required: false, default: "LOW" },
      },
    };
    expect(
      normalizeIndexQuery(parameterized, { params: { level: undefined } })
        .params,
    ).toEqual({ level: "LOW" });
  });
  it("uses ascending bounds independently of key or traversal direction", () => {
    const query = normalizeIndexQuery(base, {
      prefix: ["HIGHER"],
      range: { lt: 2 },
      direction: "desc",
    });
    const selected = [null, 3, 2, 1].filter((v) =>
      matchesIndexQuery(base, { key: ["HIGHER", v] }, query),
    );
    expect(selected).toEqual([null, 1]);
    expect(matchesIndexQuery(base, { key: ["LOW", 0] }, query)).toBe(false);
    const flipped = normalizeIndexQuery(base, {
      range: { gte: "HIGHER", lt: "LOW" },
    });
    expect(matchesIndexQuery(base, { key: ["LOW", 0] }, flipped)).toBe(false);
  });
  it("distinguishes complete from strict", () => {
    expect(normalizeIndexQuery(base)).toMatchObject({
      consistency: "eventual",
      failOnProjectionError: false,
    });
    expect(
      normalizeIndexQuery(base, { consistency: "complete" }),
    ).toMatchObject({ failOnProjectionError: false });
    expect(normalizeIndexQuery(base, { snapshot: true })).toMatchObject({
      consistency: "complete",
      failOnProjectionError: true,
    });
    const group: IndexHandle = { ...base, mode: "group" };
    expect(normalizeIndexQuery(group)).toMatchObject({
      consistency: "complete",
      failOnProjectionError: true,
    });
    expect(
      normalizeIndexQuery(group, { failOnProjectionError: false })
        .failOnProjectionError,
    ).toBe(false);
    expect(() =>
      normalizeIndexQuery(group, { consistency: "eventual" }),
    ).toThrow(IndexQueryError);
  });
  it.each([
    { eq: [] },
    { eq: ["LOW"] },
    { eq: ["UNKNOWN", 1] },
    { eq: ["LOW", 1], prefix: [] },
    { range: { lt: null } },
    { range: {} },
    { prefix: null },
    { prefix: ["LOW", -1], range: { gt: 3 } },
    { prefix: [null] },
    { prefix: ["LOW"], range: { gte: 1, gt: 0 } },
    { limit: 0 },
    { limit: 1.5 },
    { limit: 1e12 },
    { limit: null },
    { snapshot: 1 },
    { consistency: "eventual", snapshot: true },
    { direction: "reverse" },
    { timeoutMs: -1 },
    { params: { opt: true } },
    { driveId: "x" },
    { branch: "" },
    { cursor: 0 },
    { prefix: ["LOW", 2147483648] },
  ])("rejects malformed inputs %o", (input) => {
    expect(() => normalizeIndexQuery(base, input)).toThrow(
      expect.objectContaining({
        code: "INDEX_INVALID_QUERY",
        repair: "inspectSignature",
        retryable: false,
      }),
    );
  });
  it("guides callers to the enum signature without echoing submitted values", () => {
    const query = () =>
      normalizeIndexQuery(base, { eq: ["private-example", 1] });
    expect(query).toThrow(/case-sensitive enum/i);
    expect(query).not.toThrow(/private-example/);
  });
  it("does not evaluate input getters", () => {
    let count = 0;
    expect(() =>
      normalizeIndexQuery(base, {
        get eq() {
          count++;
          return ["HIGHER", 1];
        },
      }),
    ).toThrow(IndexQueryError);
    expect(count).toBe(0);
  });
  it("validates alias-specific containers and typed parameters before reading data", () => {
    const scoped: IndexHandle = {
      ...base,
      access: {
        scope: "drive",
        require: "read",
        sources: { other: { drive: "payerDrive" } },
      },
      parameters: { keys: { ...base.key[0], maxItems: 2, required: true } },
    };
    const args = { driveId: "a", payerDrive: "b", params: { keys: ["LOW"] } };
    expect(normalizeIndexQuery(scoped, args)).toMatchObject({
      containers: { driveId: "a", payerDrive: "b" },
      params: args.params,
    });
    expect(() =>
      normalizeIndexQuery(scoped, {
        ...args,
        params: { keys: ["LOW", "LOW", "LOW"] },
      }),
    ).toThrow();
    expect(() =>
      normalizeIndexQuery(scoped, { ...args, payerDrive: undefined }),
    ).toThrow();
    expect(() =>
      normalizeIndexQuery(scoped, { ...args, params: { keys: ["HIGH"] } }),
    ).toThrow();
  });
  it("uses structural errors with exact repairs after a transport hop", () => {
    const copy: unknown = JSON.parse(
      JSON.stringify(new IndexQueryError("INDEX_TIMEOUT")),
    );
    if (!copy || typeof copy !== "object")
      throw new TypeError("Expected a serialized error");
    expect(isIndexError(copy)).toBe(true);
    expect(isIndexError({ ...copy, repair: "stop" })).toBe(false);
    expect(isIndexError({ ...copy, code: "UNKNOWN" })).toBe(false);
    expect(new IndexQueryError("INDEX_TIMEOUT", true).toJSON()).toMatchObject({
      retryable: false,
      repair: "checkOutcome",
    });
  });
});
