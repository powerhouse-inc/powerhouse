import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { stringify } from "yaml";
import { ACADEMY_DIR, REPO_DIR } from "../verify/pages.ts";

export const AGENTS_DIR = join(ACADEMY_DIR, "agents");

type Wrapper = {
  /** Relative to the repository root. */
  path: string;
  /** A file in `apps/academy/agents/`. */
  source: string;
  frontmatter: Record<string, string>;
};

const WRITER =
  "Drafts or updates docs-next pages in apps/academy/docs-next, checks every claim against the source, and runs pnpm verify. Use when asked to write, add or update a docs-next page.";
const VERIFIER =
  "Checks docs-next pages for false claims about behavior, defaults, step order, errors and output, with file:line evidence. Never edits a page. Use when asked to verify or fact-check a docs-next page or section.";

/** The Claude Code wrappers `pnpm agents:sync` writes. */
export const WRAPPERS: Wrapper[] = [
  {
    path: ".claude/agents/docs-next-writer.md",
    source: "docs-next-writer.md",
    frontmatter: {
      name: "docs-next-writer",
      description: WRITER,
      tools: "Bash, Read, Edit, Write, Grep, Glob",
    },
  },
  {
    path: ".claude/agents/docs-next-verifier.md",
    source: "docs-next-verifier.md",
    frontmatter: {
      name: "docs-next-verifier",
      description: VERIFIER,
      tools: "Bash, Read, Grep, Glob",
    },
  },
  {
    path: ".claude/commands/docs-next-write.md",
    source: "docs-next-writer.md",
    frontmatter: {
      description: "Draft or update a docs-next page.",
      "argument-hint": "<task>",
    },
  },
  {
    path: ".claude/commands/docs-next-verify.md",
    source: "docs-next-verifier.md",
    frontmatter: {
      description: "Check docs-next pages against the source. Edits no page.",
      "argument-hint": "<page or section> [ph init project]",
    },
  },
  {
    path: ".claude/commands/docs-next-gaps.md",
    source: "docs-next-gaps.md",
    frontmatter: {
      description:
        "Write a report of what one docs-next section leaves out to apps/academy/.docs-reports/.",
      "argument-hint": "<section>",
    },
  },
];

/** Frontmatter, then the instruction file's text as is. */
export function renderWrapper(wrapper: Wrapper): string {
  const text = readFileSync(join(AGENTS_DIR, wrapper.source), "utf-8");
  return `---\n# Generated from apps/academy/agents/${wrapper.source} by \`pnpm agents:sync\` in apps/academy. Edit that file, not this one.\n${stringify(wrapper.frontmatter, { lineWidth: 0 })}---\n\n${text}`;
}

if (import.meta.main) {
  for (const wrapper of WRAPPERS) {
    const out = join(REPO_DIR, wrapper.path);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, renderWrapper(wrapper));
    console.log(`Wrote ${wrapper.path}`);
  }
}
