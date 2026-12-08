# Powerhouse Academy

The Docusaurus site at https://academy.vetra.io. `README.md` covers setup, slides and deploys.

| Folder | Served at | Contents |
| --- | --- | --- |
| `docs/academy/` | `/academy` | The current docs: get started, build tutorials, reference, cookbook, release notes. |
| `learn/` | `/learn` | Concepts of the Powerhouse stack. |
| `docs-next/` | `/docs-next`, development server only | The next docs. See [docs-next](#docs-next). |

## Rules

- Run commands from this folder: `pnpm install`, `pnpm dev`, `pnpm build`. The Academy has its own lockfile outside the monorepo workspace, so the root `pnpm install` doesn't install it.
- Run `pnpm build` before you call a change to `docs/` or `learn/` done. Only the build checks their links, and it fails on a broken one. `docs-next/` has its own checks; see [docs-next](#docs-next).
- Every page is MDX, `.md` files included. Escape `<` and `{` in prose, and write comments as `{/* … */}`: an HTML comment fails the build.
- Folders and `_category_.json` files make the sidebars. A number prefix such as `01-` orders a page and is not part of its URL.
- When you move or rename a page, add a redirect from its old URL to the client-redirects plugin in `docusaurus.config.ts`.
- Don't edit between `AUTO-GENERATED-…-START` and `AUTO-GENERATED-…-END` markers. `pnpm generate:cli-docs` rewrites the CLI commands in `docs/academy/04-Reference/07-CLITooling/00-PowerhouseCLI.md`, and `pnpm generate:recipe-docs` rewrites the recipes in `docs/academy/05-Lookup/00-Cookbook.md`.
- Write `docs/` and `learn/` in the voice of `STYLE.md`. The `/doc-*` commands in `.claude/commands/` review a section against the source code (`doc-review`), clarity (`doc-clarity`) and voice (`doc-voice`), and fix it (`doc-fix`).
- `pnpm check:doc-snippets` type-checks the ` ```typescript check ` blocks of the sections that `test/ph-lora/ph-lora-mapping.json` maps. Run it when you change one.

## docs-next

`docs-next/` is the next generation of the Powerhouse docs. It has two kinds of readers:

- **Coding agents.** The `@powerhousedao/ph-cli` build copies it into `dist/docs/`, with a generated `README.md` index, and the `AGENTS.md` of every Powerhouse project points agents at that copy. Each project reads the docs of its installed version.
- **People.** The Academy shows it only on the development server: run `ACADEMY_DOCS_NEXT=true pnpm dev` and open "Docs next". No build includes it. Once it is complete, it replaces `docs/academy/`.

When you change it:

- Follow `docs-next/_authoring.md`, not `STYLE.md`. Pages are plain Markdown that agents read as raw text, so MDX is not allowed.
- Run `pnpm verify` in this folder before you call a change done. It checks file names, page length, frontmatter, headings, links, anchors and MDX. It also checks commands, flags and imports against the code, catches false claims that pages have made before (`verify/checks/pitfalls.ts`), type-checks code examples, and runs Vale. A failure names the page and line. The `check` job in CI runs it on every pull request and push.
- The name and snippet checks read the packages' type declarations. Build them first with `node scripts/build-declarations.mjs` at the repository root, or with a root `pnpm build`.
- `pnpm verify:structure` runs only the structural checks. The release workflow runs it before it publishes.
- On `next/**` branches, where docs-next is frozen until 6.3 ships, name and snippet findings are reported without failing. Set `VERIFY_BRANCH` to check as another branch would.
- `pnpm verify:report --out <file>` writes every page and finding as JSON.
- To draft or check pages with a coding agent, use the writer and verifier in `agents/`. See [docs-next agents](#docs-next-agents).
- `pnpm build-docs` in `clis/ph-cli` copies the pages into `dist/docs/` and renders the `README.md` index. It fails only when it can't render that index.

### docs-next agents

Three instruction files in `agents/` work in any coding agent. Each says what to read, what to do, what to output and when to stop.

| File | Does | Writes |
| --- | --- | --- |
| `agents/docs-next-writer.md` | Drafts or updates pages, checks each claim against the source, and runs `pnpm verify`. | Pages |
| `agents/docs-next-verifier.md` | Checks behavior, defaults, step order, errors and output against the source, with `file:line` evidence. | `.docs-reports/verify-report.json` only |
| `agents/docs-next-gaps.md` | For one section, triages the commands, flags, `generate` kinds and environment variables no page names, and looks for missing tasks. | `.docs-reports/gaps-report.json` and `.docs-reports/<section>-<date>.md` |

The writer reads `docs-next/_pitfalls.md`, false claims the pages have made, and `docs-next/_decisions.md`, topics left out on purpose. The verifier reads only `_pitfalls.md`, and the gap search only `_decisions.md`. `verify/sections.json` maps each section to its source globs and commands. ph-cli doesn't ship the `_` files.

To run one in any harness, give the agent the instruction file and the input from its "Input" section, such as "Follow `apps/academy/agents/docs-next-gaps.md` for `08-connect`".

In Claude Code, `/docs-next-write <task>`, `/docs-next-verify <page or section>` and `/docs-next-gaps <section>` run them, and the `docs-next-writer` and `docs-next-verifier` agents run the first two. `pnpm agents:sync` generates those files in `.claude/` from `agents/`, and `pnpm verify` fails when they differ. Edit `agents/`, then run `pnpm agents:sync`.

No CI job runs the agents. To run the gap search on a schedule, set it up yourself:

- **Claude Code, while a session is open:** `/loop 12h /docs-next-gaps 08-connect`.
- **Claude Code in the cloud:** `/schedule`, with the prompt `/docs-next-gaps 08-connect`. The report stays in the cloud checkout, so read the agent's reply, which repeats it.
- **Vetra Code:** a scheduled task in this repository with the prompt "Follow `apps/academy/agents/docs-next-gaps.md` for `08-connect`".
