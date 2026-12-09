import { describe, expect, it } from "vitest";
import {
  byPage,
  failing,
  formatAnnotations,
  formatFindings,
  reportedOnly,
  type Category,
  type Check,
} from "./check.ts";
import { CHECKS } from "./checks/index.ts";
import { repoDocs, type Docs, type Finding } from "./pages.ts";

/** What one check found: the findings that fail and those only printed, or what it threw. */
export type CheckRun = {
  name: string;
  failing: Finding[];
  reported: Finding[];
  error?: unknown;
};

/** Runs each check of `category` on its own, so one that throws doesn't stop the others. */
export function runChecks(
  category: Category,
  docs: Docs,
  checks: Check[] = CHECKS,
  env = process.env,
): CheckRun[] {
  return checks
    .filter((check) => check.category === category)
    .map((check) => {
      try {
        const found = check.run(docs);
        return {
          name: check.name,
          failing: failing(category, found, env),
          reported: reportedOnly(category, found, env),
        };
      } catch (error) {
        return { name: check.name, failing: [], reported: [], error };
      }
    });
}

/**
 * Prints the findings that don't fail on this branch: to stderr, and as
 * annotations on GitHub Actions.
 */
export function printReported(
  findings: Finding[],
  env = process.env,
  out: Pick<NodeJS.Process, "stdout" | "stderr"> = process,
) {
  if (findings.length === 0) return;
  out.stderr.write(`${formatFindings(findings)}\n`);
  if (env.GITHUB_ACTIONS) out.stdout.write(`${formatAnnotations(findings)}\n`);
}

/**
 * One test per docs-next file per check of `category`. A failing test prints
 * each finding as `docs-next/<page>:<line>: <message>`. A check that throws
 * is one failing test.
 */
export function describeChecks(category: Category) {
  const docs = repoDocs();
  const runs = runChecks(category, docs);
  printReported(runs.flatMap((run) => run.reported));
  for (const run of runs) {
    describe(run.name, () => {
      if ("error" in run) {
        it("runs", () => {
          throw run.error;
        });
        return;
      }
      const findings = byPage(run.failing);
      it.each(docs.files)("%s", (file) => {
        expect(formatFindings(findings.get(file) ?? [])).toBe("");
      });
      it("finds nothing outside the docs-next files", () => {
        const elsewhere = [...findings]
          .filter(([page]) => !docs.files.includes(page))
          .flatMap(([, list]) => list);
        expect(formatFindings(elsewhere)).toBe("");
      });
    });
  }
}
