import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { failing, targetBranch, type Category } from "./check.ts";
import { checkCli, type Claim } from "./checks/cli.ts";
import { exportsResult } from "./checks/exports.ts";
import { CHECKS } from "./checks/index.ts";
import { repoDocs, type Docs, type Finding } from "./pages.ts";
import { findGaps, type Gap } from "./sections.ts";
import { snippetsResult, type Coverage } from "./snippets.ts";

export type ReportFinding = Finding & {
  check: string;
  category: Category;
  /** Whether it fails `pnpm verify` on this branch. */
  fails: boolean;
};

export type Report = {
  branch?: string;
  pages: { path: string; id: string; title?: string; description?: string }[];
  findings: ReportFinding[];
  /** Every command, flag and import the pages name, with what it resolved to. */
  claims: Claim[];
  /** Commands, flags, `generate` kinds and environment variables no page names, by section. */
  gaps: Gap[];
  /** How many TypeScript fences are checked in full, as partial or project-specific, or excluded. */
  snippets: Coverage;
};

export function buildReport(docs: Docs = repoDocs()): Report {
  const findings: ReportFinding[] = CHECKS.flatMap((check) => {
    const found = check.run(docs);
    const fails = new Set(failing(check.category, found));
    return found.map((finding) => ({
      ...finding,
      check: check.name,
      category: check.category,
      fails: fails.has(finding),
    }));
  });
  for (const finding of exportsResult(docs).findings) {
    if (finding.severity !== "report") continue;
    findings.push({
      ...finding,
      check: "inline identifiers are exports",
      category: "names",
      fails: false,
    });
  }
  const claims = [...checkCli(docs).claims, ...exportsResult(docs).claims].sort(
    (a, b) => a.page.localeCompare(b.page) || a.line - b.line,
  );
  return {
    branch: targetBranch(),
    pages: docs.pages.map(({ path, id, title, description }) => ({
      path,
      id,
      title,
      description,
    })),
    findings: findings.sort(
      (a, b) => a.page.localeCompare(b.page) || a.line - b.line,
    ),
    claims,
    gaps: findGaps(docs, claims),
    snippets: snippetsResult(docs).coverage,
  };
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: { out: { type: "string", short: "o" } },
  });
  const json = `${JSON.stringify(buildReport(), null, 2)}\n`;
  if (values.out) {
    const out = resolve(values.out);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, json);
    console.error(`Wrote ${out}`);
  } else {
    process.stdout.write(json);
  }
}
