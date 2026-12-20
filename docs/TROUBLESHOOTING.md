# Troubleshooting

Repo traps that cost maintainers time. Each entry: symptom, cause, fix.

## Build & dists

- **Tests pass or fail against code you didn't write.** Unless a `vitest.config.ts` sets a `source` condition or source aliases, workspace deps resolve to `dist/` (e.g. `packages/reactor` reads `@powerhousedao/shared` from dist; `apps/switchboard` aliases only reactor, reactor-api and reactor-drive to source). After a merge or an edit in a dependency, that dist is stale. Run `pnpm build` in each dep whose `dist/` predates its last `src` commit before trusting a red or a green.
- **Edits to `@powerhousedao/shared` have no effect downstream.** `pnpm tsc --build` there is `emitDeclarationOnly` into `.tsbuild`; the runtime dist comes only from `pnpm build` (`tsx ./bundle.ts`). Rebuild it before running other packages' tests. A new export shows up as "X is not a function".
- **Pre-commit rewrites your staged files.** lint-staged runs `oxlint --fix` and `oxfmt` on staged files. Re-stage only your own paths.

## Tests

- **reactor-browser test "passes" in milliseconds.** Its vitest config has a `browser` project (Playwright Chromium) and a `node` project (`*.node.test.ts`). Run `pnpm test`, or `pnpm exec vitest run --project browser <file>`. A run with no `browser (chromium)` label didn't use the browser.
- **A page's form post passes its fetch tests but is refused in a browser.** Node's `fetch` sends the headers a test sets; a browser sends its own: `Origin: null` on a same-origin POST from a page with `Referrer-Policy: no-referrer`, and `form-action` CSP checks on the redirect a post answers with. Drive such pages in headless Chromium, as `test/switchboard/src/oauth-pages.test.ts` does.
- **A second Postgres from a compose override fails to bind 5433.** Compose merges `ports` lists. Use `ports: !override` in the override file and point tests at it with `REACTOR_TEST_PG_URL`.

## CI

- **Codegen breaks on main after a green PR, Windows only.** `do-codegen-tests-windows` in `.github/workflows/codegen-tests.yml` skips pull requests. Check the first red main run after a green one; it's usually the PR that just merged (backslash paths from `path.join`, EBUSY on a dir the test chdir'd into).
- **"Workflow Piece E2E" green on a PR, red on main.** In `e2e-tests.yml` the workflow UI step runs on PRs only when the diff touches `packages/workflow`, `reactor-workflow`, `pieces-framework` or `apps/switchboard/src/workflow`; it always runs on main. Check the "Run workflow UI tests" step's conclusion, not the job's.
- **Recipes E2E red on `semantic-search :: start` with `Error (429)`.** The HuggingFace Hub rate-limits runner IPs when the model cache (`e2e-tests.yml`, "Cache the semantic-search embedding model") misses. It isn't your diff. Re-run the job.

## Reactor runtime

- **Event subscriber assertions race in tests.** Neither `SimpleJobExecutor` nor `WorkerPoolJobExecutorManager` awaits its `JOB_WRITE_READY` emit. `EventBus.emit` awaits subscribers one at a time over a snapshot. Resolve a promise from the subscriber and await it instead of checking a flag.
- **Waiting for `WRITE_READY` hangs or ends early.** It isn't terminal. Only `READ_READY` and `FAILED` are.
- **A new terminal job error retries until the limit.** `JobResultHandler` (`packages/reactor/src/executor/job-result-handler.ts`) retries any error missing from its `isError` allow-list. Add yours there. Only `name`, `message`, `stack` and `documentId` survive the queue and worker hops, so classify by `name`.

## Release/deploy

- **A new public package publishes without `dist/`.** `pnpm pack` honours the root `.gitignore`, which ignores `dist`. Give every non-private package a `files` allowlist (or an `.npmignore`, as `apps/switchboard` has).
- **Release Branch red every night on `fatal: tag 'vX' already exists`.** An earlier run published to npm and pushed the tag, but its `chore(release)` commit never reached the branch, so each run computes the same version again. Find the run that first failed and the commit the tag points to (`git show vX`), then merge that commit into the branch. Merge it rather than cherry-pick it, so the tag stays in the branch's history and the next changelog starts from it.
- **Release red on `ERR_PNPM_PROVENANCE_SIGN` (Sigstore 5xx) or a registry 5xx for one package.** Each package's `pnpm publish` already retries these six times with backoff (`releases/publish-retry.cjs`, wired in by `releases/patch-nx-publish.ts`); the log shows every retry. A run that still fails means Sigstore or npm was down for minutes: check status.sigstore.dev, then rerun, or dispatch with `provenance=false` to publish unsigned. Packages published before the failure are skipped on the rerun.
- **Academy deploy red or timing out.** Pushes to `cr.vetra.io` vary widely in speed (`deploy-academy.yml` allows 40 minutes). Read the build step's first error before blaming the registry; an MDX error can hide behind it. The image pins `node:24` because Node 25+ dropped corepack.
