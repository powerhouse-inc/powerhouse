import { describe, expect, it } from "vitest";
import {
  failing,
  formatAnnotations,
  reportedOnly,
  reportsOnly,
  targetBranch,
} from "./check.ts";
import type { Finding } from "./pages.ts";

const finding = (severity: Finding["severity"]): Finding => ({
  page: "01-start/01-page.md",
  line: 1,
  message: "a problem",
  severity,
});

describe("targetBranch", () => {
  it("prefers VERIFY_BRANCH, then a pull request's base, then the pushed branch", () => {
    expect(
      targetBranch({
        VERIFY_BRANCH: "next/6.4",
        GITHUB_BASE_REF: "main",
        GITHUB_REF_NAME: "feature",
      }),
    ).toBe("next/6.4");
    expect(
      targetBranch({ GITHUB_BASE_REF: "main", GITHUB_REF_NAME: "3456/merge" }),
    ).toBe("main");
    expect(
      targetBranch({ GITHUB_BASE_REF: "", GITHUB_REF_NAME: "next/6.4" }),
    ).toBe("next/6.4");
    expect(targetBranch({})).toBeUndefined();
  });
});

describe("failing", () => {
  it("fails on errors and warnings, never on report-only findings", () => {
    expect(
      failing(
        "structure",
        [finding("error"), finding("warning"), finding("report")],
        {},
      ).map(({ severity }) => severity),
    ).toEqual(["error", "warning"]);
  });

  it("reports name and snippet findings on next/** without failing", () => {
    const env = { GITHUB_BASE_REF: "next/6.4" };
    expect(reportsOnly("names", env)).toBe(true);
    expect(reportsOnly("snippets", env)).toBe(true);
    expect(failing("snippets", [finding("error")], env)).toEqual([]);
    expect(failing("structure", [finding("error")], env)).toHaveLength(1);
    expect(failing("prose", [finding("error")], env)).toHaveLength(1);
    expect(
      failing("names", [finding("error")], { GITHUB_REF_NAME: "release/6.3" }),
    ).toHaveLength(1);
  });

  it("treats a pull request from next/** into main as next/** docs", () => {
    const env = { GITHUB_HEAD_REF: "next/6.4", GITHUB_BASE_REF: "main" };
    expect(reportsOnly("names", env)).toBe(true);
    expect(reportsOnly("structure", env)).toBe(false);
    expect(
      reportsOnly("names", {
        GITHUB_HEAD_REF: "feature",
        GITHUB_BASE_REF: "main",
      }),
    ).toBe(false);
    expect(
      reportsOnly("names", {
        VERIFY_BRANCH: "main",
        GITHUB_HEAD_REF: "next/6.4",
      }),
    ).toBe(false);
  });
});

describe("reportedOnly", () => {
  it("keeps on next/** the findings failing drops there, and nothing elsewhere", () => {
    const findings = [finding("error"), finding("warning"), finding("report")];
    expect(
      reportedOnly("names", findings, { VERIFY_BRANCH: "next/6.4" }).map(
        ({ severity }) => severity,
      ),
    ).toEqual(["error", "warning"]);
    expect(reportedOnly("names", findings, { VERIFY_BRANCH: "main" })).toEqual(
      [],
    );
    expect(
      reportedOnly("structure", findings, { VERIFY_BRANCH: "next/6.4" }),
    ).toEqual([]);
  });
});

describe("formatAnnotations", () => {
  it("writes a ::warning per finding at its repository path and line, escaped", () => {
    expect(
      formatAnnotations([
        { ...finding("error"), line: 7, message: "100% wrong:\nsee a, b" },
        { ...finding("warning"), page: "02-x/01-a,b.md" },
      ]),
    ).toBe(
      [
        "::warning file=apps/academy/docs-next/01-start/01-page.md,line=7::100%25 wrong:%0Asee a, b",
        "::warning file=apps/academy/docs-next/02-x/01-a%2Cb.md,line=1::a problem",
      ].join("\n"),
    );
  });
});
