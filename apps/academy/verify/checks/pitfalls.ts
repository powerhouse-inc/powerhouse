import type { Check } from "../check.ts";
import { allPages, type Finding, type Page } from "../pages.ts";

/**
 * A false claim with a fixed form that a page has made. `docs-next/_pitfalls.md`
 * keeps the false claims no pattern can catch.
 */
export type Pitfall = {
  /** Code fences only, or the whole page. */
  in: "fences" | "page";
  pattern: RegExp;
  /** A match counts only when its line also matches this. */
  line?: RegExp;
  /** The page is fine when it also matches this anywhere. */
  unless?: RegExp;
  /** The fact, and the source that shows it. */
  fact: string;
};

export const PITFALLS: Pitfall[] = [
  {
    in: "page",
    pattern: /\bCI=true\b/,
    line: /notice|outdated|update/i,
    fact: "only `CI=1` or `PH_NO_UPDATE_CHECK=1` silences the outdated-version notice (clis/ph-cmd/src/utils/version-check.ts)",
  },
  {
    in: "page",
    pattern: /No packages found in the project\./,
    fact: "`ph list` prints `No packages found in the project`, with no period (clis/ph-cli/src/commands/list.ts)",
  },
  {
    in: "fences",
    pattern: /(?<!\bawait\s+)\b(?:isDocumentZip|parseBulkArchive)\s*\(/,
    fact: "both are async: without `await`, `isDocumentZip` gives a promise, which is always truthy, and `parseBulkArchive` doesn't give the files (packages/shared/document-model/files.ts)",
  },
  {
    in: "fences",
    pattern: /\$\{[^}]*fileExtension\}\.phd/,
    fact: "the scaffold's `extension` starts with a dot, so the name becomes `name..inv.phd`: strip the dot first, as Connect's export does (packages/codegen/src/templates/code-first/document-model.ts, packages/reactor-browser/src/actions/document.ts)",
  },
  {
    in: "fences",
    pattern: /\bgetNamespace\(\s*\)\s*:/,
    fact: "the generated `factory.ts` calls `getNamespace(driveId)`, so an override without the parameter fails `tsc` with TS2554: write `getNamespace(driveId: string): string` (packages/codegen/src/templates/processors/relational-db/processor.ts)",
  },
  {
    in: "fences",
    pattern: /\bfrom\s+["']luxon["']/,
    unless: /@types\/luxon/,
    fact: "`luxon` ships no types, so the import fails `tsc` with TS7016: tell the reader to add `@types/luxon` as a dev dependency",
  },
  {
    in: "fences",
    pattern: /\baddTodoItem\b|\bitems\s*\{\s*id\s+text\b/,
    fact: "the scaffolded `TodoList` item has `label`, and its operation is `addItem`: copy names from the generated schema (packages/codegen/src/templates/code-first/document-model.ts)",
  },
];

/** `pattern` without the `g` and `y` flags, plus `extra`, so `test` keeps no state. */
const withFlags = (pattern: RegExp, extra = "") =>
  new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, "") + extra);

/** Each match of a pitfall on the pages, at its line. */
export function pitfallFindings(
  pages: Page[],
  pitfalls: Pitfall[] = PITFALLS,
): Finding[] {
  const findings: Finding[] = [];
  for (const page of pages) {
    const texts = {
      page: [{ value: page.body, line: 1 }],
      fences: page.fences.map((fence) => ({
        value: fence.value,
        line: fence.line + 1,
      })),
    };
    for (const pitfall of pitfalls) {
      if (pitfall.unless && withFlags(pitfall.unless).test(page.body)) continue;
      const global = withFlags(pitfall.pattern, "g");
      const onLine = pitfall.line && withFlags(pitfall.line);
      for (const { value, line } of texts[pitfall.in]) {
        const lines = value.split("\n");
        for (const match of value.matchAll(global)) {
          const offset = value.slice(0, match.index).split("\n").length - 1;
          if (onLine && !onLine.test(lines[offset])) continue;
          findings.push({
            page: page.path,
            line: line + offset,
            message: `\`${match[0].replace(/\s+/g, " ")}\`: a known false claim. ${pitfall.fact}.`,
            severity: "error",
          });
        }
      }
    }
  }
  return findings;
}

/** The false claims of `PITFALLS`, wherever a page repeats one. */
export const knownPitfalls: Check = {
  name: "known false claims",
  category: "names",
  run: (docs) => pitfallFindings(allPages(docs)),
};
