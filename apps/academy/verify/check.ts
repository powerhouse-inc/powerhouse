import type { Docs, Finding } from "./pages.ts";

/**
 * - `structure`: frontmatter, headings, links, MDX and file layout. The release runs these.
 * - `names`: commands, flags, exports and known false claims checked against the code.
 * - `snippets`: type-checked code fences.
 * - `prose`: Vale.
 */
export type Category = "structure" | "names" | "snippets" | "prose";

export type Check = {
  name: string;
  category: Category;
  run: (docs: Docs) => Finding[];
};

/**
 * The branch a run checks: the pull request's base, or the pushed branch.
 * `VERIFY_BRANCH` overrides both.
 */
export function targetBranch(env = process.env): string | undefined {
  return env.VERIFY_BRANCH || env.GITHUB_BASE_REF || env.GITHUB_REF_NAME;
}

/**
 * The branches a run's docs belong to: `VERIFY_BRANCH` alone when set, else
 * a pull request's own branch and its base, or the pushed branch.
 */
function docsBranches(env = process.env): string[] {
  if (env.VERIFY_BRANCH) return [env.VERIFY_BRANCH];
  return [env.GITHUB_HEAD_REF, env.GITHUB_BASE_REF, env.GITHUB_REF_NAME].filter(
    (branch): branch is string => !!branch,
  );
}

/**
 * docs-next is frozen on `next/**` until 6.3 ships, so name and snippet
 * findings there are reported without failing. A pull request from a
 * `next/**` branch (the release preparation) carries that branch's docs too.
 * Remove this in the 6.4 docs rewrite.
 */
export function reportsOnly(category: Category, env = process.env): boolean {
  return (
    docsBranches(env).some((branch) => branch.startsWith("next/")) &&
    (category === "names" || category === "snippets")
  );
}

/** The findings that fail `pnpm verify` for a check of `category`. */
export function failing(
  category: Category,
  findings: Finding[],
  env = process.env,
): Finding[] {
  if (reportsOnly(category, env)) return [];
  return findings.filter((finding) => finding.severity !== "report");
}

/** The findings `pnpm verify` prints without failing on: those `failing` drops on `next/**`. */
export function reportedOnly(
  category: Category,
  findings: Finding[],
  env = process.env,
): Finding[] {
  if (!reportsOnly(category, env)) return [];
  return findings.filter((finding) => finding.severity !== "report");
}

const escapeData = (text: string) =>
  text.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
const escapeProperty = (text: string) =>
  escapeData(text).replace(/:/g, "%3A").replace(/,/g, "%2C");

/** A GitHub Actions `::warning` command per finding, which annotates its line in a pull request. */
export function formatAnnotations(findings: Finding[]): string {
  return findings
    .map(
      ({ page, line, message }) =>
        `::warning file=${escapeProperty(`apps/academy/docs-next/${page}`)},line=${line}::${escapeData(message)}`,
    )
    .join("\n");
}

/** `docs-next/<page>:<line>: <message>`, one per line. */
export function formatFindings(findings: Finding[]): string {
  return findings
    .map(
      ({ page, line, message, severity }) =>
        `docs-next/${page}:${line}: ${severity === "error" ? "" : `${severity}: `}${message}`,
    )
    .join("\n");
}

/** Groups findings by page, keeping each page's findings in line order. */
export function byPage(findings: Finding[]): Map<string, Finding[]> {
  const pages = new Map<string, Finding[]>();
  for (const finding of [...findings].sort((a, b) => a.line - b.line)) {
    const list = pages.get(finding.page) ?? [];
    list.push(finding);
    pages.set(finding.page, list);
  }
  return pages;
}
