import { describe, expect, it } from "vitest";
import type { Check } from "./check.ts";
import { printReported, runChecks } from "./describe-checks.ts";
import type { Docs, Finding } from "./pages.ts";

const docs: Docs = {
  root: "",
  pages: [],
  files: ["01-start/01-page.md"],
  references: [],
};

const finding: Finding = {
  page: "01-start/01-page.md",
  line: 3,
  message: "`ph frobnicate`: no such command",
  severity: "error",
};

const check = (name: string, run: Check["run"]): Check => ({
  name,
  category: "names",
  run,
});

describe("runChecks", () => {
  const checks = [
    check("throws", () => {
      throw new SyntaxError(
        "Invalid flags supplied to RegExp constructor 'gg'",
      );
    }),
    check("finds", () => [finding]),
    { ...check("other category", () => [finding]), category: "prose" as const },
  ];

  it("keeps running the other checks when one throws", () => {
    const runs = runChecks("names", docs, checks, {});
    expect(runs.map(({ name }) => name)).toEqual(["throws", "finds"]);
    expect(String(runs[0].error)).toBe(
      "SyntaxError: Invalid flags supplied to RegExp constructor 'gg'",
    );
    expect(runs[1]).toEqual({
      name: "finds",
      failing: [finding],
      reported: [],
    });
  });

  it("reports name findings on next/** instead of failing on them", () => {
    const [run] = runChecks("names", docs, [checks[1]], {
      VERIFY_BRANCH: "next/6.4",
    });
    expect(run).toEqual({ name: "finds", failing: [], reported: [finding] });
  });
});

describe("printReported", () => {
  const capture = (findings: Finding[], env: Record<string, string>) => {
    const out = { stdout: "", stderr: "" };
    printReported(findings, env, {
      stdout: { write: (text: string) => (out.stdout += text) },
      stderr: { write: (text: string) => (out.stderr += text) },
    } as unknown as Pick<NodeJS.Process, "stdout" | "stderr">);
    return out;
  };

  it("prints each finding to stderr, and annotates it on GitHub Actions", () => {
    expect(capture([finding], {})).toEqual({
      stdout: "",
      stderr:
        "docs-next/01-start/01-page.md:3: `ph frobnicate`: no such command\n",
    });
    expect(capture([finding], { GITHUB_ACTIONS: "true" }).stdout).toBe(
      "::warning file=apps/academy/docs-next/01-start/01-page.md,line=3::`ph frobnicate`: no such command\n",
    );
    expect(capture([], { GITHUB_ACTIONS: "true" })).toEqual({
      stdout: "",
      stderr: "",
    });
  });
});
