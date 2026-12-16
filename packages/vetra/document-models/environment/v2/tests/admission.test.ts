import { describe, expect, it } from "vitest";
import {
  BUILDER_ACTION_TYPES,
  Environment,
  EnvironmentV2,
  LABS_ONLY_ACTION_TYPES,
} from "../../index.js";
import { MAX_TEXT_LENGTH } from "../definition.js";
import {
  actions,
  created,
  judge,
  lastError,
  lastErrorName,
  run,
  T,
  T2,
} from "./helpers.js";

const { setAddress } = actions;

describe("Environment v2: the address until Labs admits it", () => {
  it("is the latest version, and a new one is not admitted and has no verdicts", () => {
    expect(Environment).toBe(EnvironmentV2);
    expect(run(created).state.global).toMatchObject({
      verdicts: [],
      admitted: false,
    });
  });

  it("setAddress changes name and subdomain before admission", () => {
    const d = run(
      created,
      setAddress({ name: "other", subdomain: "elsewhere" }),
    );
    expect(lastError(d)).toBe("");
    expect(d.state.global).toMatchObject({
      name: "other",
      subdomain: "elsewhere",
    });
  });

  it("setAddress is refused before create", () => {
    const d = run(setAddress({ name: "other", subdomain: "elsewhere" }));
    expect(lastErrorName(d)).toBe("NotCreated");
    expect(d.operations.global.at(-1)?.errorCode).toBe("NOT_CREATED");
    expect(lastError(d)).toBe("Create the environment first.");
    expect(d.state.global).toMatchObject({ name: "", subdomain: "" });
    expect(
      lastError(run(setAddress({ name: "x", subdomain: "y" }), created)),
    ).toBe("");
  });

  it("setAddress checks the shape as create does", () => {
    expect(
      lastError(run(created, setAddress({ name: "Bad", subdomain: "demo" }))),
    ).toMatch(/name/);
    expect(
      lastError(run(created, setAddress({ name: "demo", subdomain: "cr" }))),
    ).toMatch(/reserved/);
    expect(
      lastError(
        run(created, setAddress({ name: "demo-pr-4", subdomain: "demo" })),
      ),
    ).toMatch(/pull requests/);
    expect(
      lastError(
        run(created, setAddress({ name: "demo", subdomain: "demo-pr-4" })),
      ),
    ).toMatch(/pull requests/);
  });

  it("setAddress is refused once admitted", () => {
    const d = run(
      created,
      judge({ admits: true }),
      setAddress({ name: "other", subdomain: "elsewhere" }),
    );
    expect(lastErrorName(d)).toBe("AlreadyAdmitted");
    expect(d.state.global).toMatchObject({ name: "demo", subdomain: "demo" });
  });
});

describe("Environment v2: Labs' verdicts", () => {
  it("judge upserts a verdict by operation id", () => {
    const d = run(
      created,
      judge({ operationId: "op-1", accepted: false, reason: "Taken.", at: T }),
      judge({ operationId: "op-2", accepted: true, at: T }),
      judge({ operationId: "op-1", accepted: true, reason: null, at: T2 }),
    );
    expect(lastError(d)).toBe("");
    expect(d.state.global.verdicts).toStrictEqual([
      { operationId: "op-1", accepted: true, reason: null, at: T2 },
      { operationId: "op-2", accepted: true, reason: null, at: T },
    ]);
  });

  it("judge with admits sets admitted for good", () => {
    const admitted = run(created, judge({ admits: true }));
    expect(admitted.state.global.admitted).toBe(true);
    const later = run(
      created,
      judge({ admits: true }),
      judge({ operationId: "op-later", accepted: false, admits: false }),
    );
    expect(lastError(later)).toBe("");
    expect(later.state.global.admitted).toBe(true);
  });

  it("judge keeps a reason to the model's text length", () => {
    const d = run(
      created,
      judge({ accepted: false, reason: "x".repeat(MAX_TEXT_LENGTH + 100) }),
    );
    expect(d.state.global.verdicts[0]?.reason).toHaveLength(MAX_TEXT_LENGTH);
  });

  it("judge admits only with an accepted verdict", () => {
    const d = run(created, judge({ accepted: false, admits: true }));
    expect(lastError(d)).toMatch(/accepted/);
    expect(d.state.global).toMatchObject({ admitted: false, verdicts: [] });
  });
});

describe("Environment v2: who writes what", () => {
  const spec = EnvironmentV2.definition.specifications.find(
    (s) => s.version === 2,
  )!;
  const operations = spec.modules.flatMap((m) => m.operations);
  const types = operations.map((o) => o.actionType);
  const typeOf = (creatorKey: string) =>
    operations.find((o) => o.creatorKey === creatorKey)?.actionType;

  it("every action type is either Labs' or the builder's", () => {
    for (const type of LABS_ONLY_ACTION_TYPES)
      expect(BUILDER_ACTION_TYPES.has(type)).toBe(false);
    expect(
      [...LABS_ONLY_ACTION_TYPES, ...BUILDER_ACTION_TYPES].sort(),
    ).toStrictEqual([...types].sort());
  });

  it("Labs alone writes verdicts, rollouts, syncs, the settings revision, the waiting and previews", () => {
    const moduleOps = (name: string) =>
      spec.modules
        .find((m) => m.name === name)!
        .operations.map((o) => o.creatorKey);
    const labsOnly = [
      "judge",
      ...moduleOps("rollout").filter((k) => k !== "resumeFollowing"),
      ...moduleOps("sync"),
      "setSettingsRevision",
      "addWaiting",
      "createPreview",
      "movePreview",
    ];
    expect([...LABS_ONLY_ACTION_TYPES].sort()).toStrictEqual(
      labsOnly.map(typeOf).sort(),
    );
    for (const builder of ["setAddress", "resumeFollowing", "create"])
      expect(BUILDER_ACTION_TYPES.has(typeOf(builder)!)).toBe(true);
  });
});
