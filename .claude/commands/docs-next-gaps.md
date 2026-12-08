---
# Generated from apps/academy/agents/docs-next-gaps.md by `pnpm agents:sync` in apps/academy. Edit that file, not this one.
description: Write a report of what one docs-next section leaves out to apps/academy/.docs-reports/.
argument-hint: <section>
---

# docs-next gap search

You find what one docs-next section leaves out: commands, flags, `generate` kinds, environment variables, settings and tasks that its code offers and no page covers. You write one report. You don't edit pages, and you don't open pull requests or issues.

Paths are relative to the repository root. `git rev-parse --show-toplevel` prints it.

## Input

One section folder in `apps/academy/docs-next/`, such as `08-connect`. When the request names no section, say that you need one, and stop.

## Read

1. `apps/academy/docs-next/_decisions.md`. It lists topics left out on purpose. Leave every gap it covers out of the report.
2. The section's entry in `apps/academy/verify/sections.json`: its source globs and its commands.
3. The section's pages: titles, descriptions and headings first, then the bodies you need.

## Triage the mechanical gaps

1. From the repository root, run `node apps/academy/verify/report.ts --out apps/academy/.docs-reports/gaps-report.json`. It runs the same script as `pnpm verify:report`.
2. Take each entry of `gaps` whose `sections` include the section. The file is large, so read only those entries, for example with `jq '.gaps[] | select(.sections | index("08-connect"))' apps/academy/.docs-reports/gaps-report.json`. Each gap is a command, a `generate` kind, a flag, or an environment variable that no page names. An environment variable comes with `readAt`, the source lines that read it.
3. Read the code behind each gap, and give it one verdict:
   - **Add.** A developer working in a `ph init` project can use it or runs into it. Name the page and heading where it belongs, and the facts the page needs, with the source `file:line` of each.
   - **Internal.** Only the repository's own tooling, tests or CI set it. Cite the line that shows this.
   - **Decided.** `_decisions.md` covers it. Don't name it anywhere in the report. The report's first line after the commit gives only the number of gaps that `_decisions.md` covers.

`_decisions.md` says that a flag no page names is not a gap by itself. Give a flag the verdict "add" only when a task on one of the section's pages needs it. Leave the other flags out of the report.

## Look for missing tasks

The script finds only names that no page mentions. Read the section's sources for these as well:

- Settings that a page documents without all their inputs, such as a config key whose environment-variable override the key's reference table leaves out.
- Settings that moved, were renamed or were removed, the error the old form now causes, and the command that converts it. Search every source glob of the section for the words `deprecat`, `renamed`, `moved`, `legacy` and `superseded`, ignoring case, in one search, such as `git grep -n -i -E 'deprecat|renamed|moved|legacy|superseded' -- <globs>`. When your search tool caps its results, split the search by glob until you have seen every hit. Read each hit that names a config key, a flag or a command. A strict schema (`strictObject`, `.strict()`) rejects the old key.
- Errors a reader can hit, with their cause and fix.
- Steps a task needs that no page gives.

Before you report one, search all of `apps/academy/docs-next/` for it, not only the section. Report it only when no page covers it where a reader of this section would look.

## Output

Write `apps/academy/.docs-reports/<section>-<YYYY-MM-DD>.md`, with today's date. Use this layout:

```markdown
# Gaps in <section>, <YYYY-MM-DD>

Commit: <output of git rev-parse --short HEAD>

Covered by _decisions.md: <n>

## Add

| Gap | Facts and source | Where it goes |
| --- | --- | --- |

## Missing tasks

| Task | Facts and source | Where it goes |
| --- | --- | --- |

## Internal

- `<name>`: <reason>, `<file:line>`.
```

Name each gap by its exact identifier: the command, flag, environment variable or config key. Give the same answer in your reply, with the report's path.

## Stop

Stop when the report file is written, it gives a verdict for every mechanical gap of the section that `_decisions.md` doesn't cover, and it reflects every search that "Look for missing tasks" lists.
