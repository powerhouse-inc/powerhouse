# Powerhouse Academy

Comprehensive documentation and learning resources for the Powerhouse ecosystem.

This documentation website is built using [Docusaurus](https://docusaurus.io/), a modern static website generator.

The site has two sections, each with its own folder and sidebar: **Docs** (`docs/academy/`, served under `/academy`) and **Learn** (`learn/`, served under `/learn`). To contribute, edit the MDX in either folder on a branch and open a PR against `main`. Build and serve locally before pushing — the build fails on broken links. Merging to `main` auto-deploys the **dev** site; see [Updating and deploying the docs](#updating-and-deploying-the-docs) for how changes reach staging and production.

## 🤖 LLM-Optimized Documentation

`pnpm build` generates `static/llms.txt` and `static/llms-full.txt` from `docs/` and `learn/`. The site serves them at https://academy.vetra.io/llms.txt and https://academy.vetra.io/llms-full.txt.

The files are gitignored and not committed. To produce them locally, for example to inspect them or before `pnpm dev` (which does not generate them), run:

```bash
pnpm generate:llm-docs
```

### Installation

The academy is its own pnpm project with its own lockfile, outside the monorepo workspace, so the root `pnpm install` doesn't install it. It is still versioned and released with the monorepo.

```
$ pnpm install        # from apps/academy
$ pnpm academy:install  # or from the repo root
```

### Local Development

```
$ pnpm dev            # from apps/academy
$ pnpm academy:dev    # or from the repo root
```

This command starts a local development server and opens up a browser window. Most changes are reflected live without having to restart the server. The server will break upon broken links or big navigation/relinking.

To preview `docs-next/`, the next docs, start the server with `ACADEMY_DOCS_NEXT=true pnpm dev`. A "Docs next" navbar link then opens them at `/docs-next`. Only the development server reads the flag; `pnpm build` never includes `docs-next/`.

### Build

```
$ pnpm build
```

This command generates static content into the `build` directory and can be served using any static contents hosting service.

### Updating and deploying the docs

The site is built as a Docker image (`cr.vetra.io/academy/academy`) and served on Kubernetes — it is **not** published to npm, GitHub Pages, or Heroku. Its build and deploy are fully decoupled from the monorepo's npm package releases.

| Site | URL |
| ---- | --- |
| Production | https://academy.vetra.io |
| Staging | https://academy.staging.vetra.io |
| Dev | https://academy.dev.vetra.io |

There are two ways docs get deployed:

1. **Automatic → dev.** Any change under `apps/academy` merged to `main` triggers the `Academy` workflow (`.github/workflows/academy.yml`): it builds a short-SHA-tagged image and deploys it to **academy.dev.vetra.io**.

2. **Manual publish → any site.** The `Deploy Academy` workflow (`.github/workflows/deploy-academy.yml`) builds a chosen branch and publishes it to a chosen site. GitHub → **Actions** → **Deploy Academy** → **Run workflow**:
   - **branch** (default `main`) — the branch to build.
   - **environment** (default `academy`) — the target site (`academy` = production).

   Ship the latest docs to **production** by running it with the defaults. Preview a feature branch by picking it and targeting `dev`. Roll back by running it against an earlier branch or commit.

Images are tagged `cr.vetra.io/academy/academy:<short-sha>` (immutable, pinned by Kubernetes) plus a moving channel pointer (`dev`, `staging`, or `latest` for production).

### Slides

Slides are created using [Marp](https://marp.app/), a Markdown-based presentation tool. Slide files are stored in the `slides/` directory.

#### Preview slides locally

```
$ pnpm slides:preview
```

This starts a local server to preview your slides in the browser.

#### Build slides

```
$ pnpm slides:build
```

This generates HTML files from the markdown slides.

#### Creating slides

1. Create a new markdown file in the `slides/` directory
2. Add the Marp frontmatter at the top:
   ```markdown
   ---
   marp: true
   paginate: true
   theme: default
   ---
   ```
3. Separate slides using `---`
4. Use standard markdown syntax for content
5. For images, use markdown syntax or Marp directives like `![bg right:40% contain](image.png)`
