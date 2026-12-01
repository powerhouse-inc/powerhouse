# Powerhouse Academy

The Docusaurus site at https://academy.vetra.io. `README.md` covers setup, slides and deploys.

| Folder | Served at | Contents |
| --- | --- | --- |
| `docs/academy/` | `/academy` | The current docs: get started, build tutorials, reference, cookbook, release notes. |
| `learn/` | `/learn` | Concepts of the Powerhouse stack. |
| `docs-next/` | `/docs-next`, development server only | The next docs. See [docs-next](#docs-next). |

## Rules

- Run commands from this folder: `pnpm install`, `pnpm dev`, `pnpm build`. The Academy has its own lockfile outside the monorepo workspace, so the root `pnpm install` doesn't install it.
- Run `pnpm build` before you call a change done. Only the build checks links, and it fails on a broken one.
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
- Run `pnpm build-docs` in `clis/ph-cli`. It fails on frontmatter, heading, link, anchor and MDX problems, and the ph-cli build, so the release, fails on them too.
