# Docs evals

The [task catalog](TASKS.md) links the 77 developer requests to their measured behaviors, main docs pages, tests and intentionally wrong solutions. The original 18 requests and 59 additions share the same grading rules. Each task has a Harbor-compatible project, an instruction, a reference solution, a starter and at least one faulty implementation.

The [first comparison](RESULTS.md) shows the outcomes for every client and request, how the new tasks changed coverage, and which results need a closer look.

## Compare local subscriptions

Run the following from `apps/academy` with Node 24, the Academy dependencies, Docker, Claude Code and Codex installed. Sign the two CLIs in with Claude and ChatGPT subscriptions. The runner checks the login type, removes API key and endpoint overrides from the client environment, and uses `claude-haiku-5-5`, `claude-sonnet-5-6` and `gpt-6-luna`. The client processes stay on the host. Project commands run inside disposable, network-disabled containers without host mounts. The local clients can consume subscription limits.

Build the two bases once for a full comparison. A selection without Studio needs only the first release.

```sh
for version in 6.4.0-next.19 6.4.0-next.18; do
  docker build --build-arg PH_VERSION="$version" --build-arg CACHEBUST="$version" \
    -t "ph-evals-base:published-$version" evals/base
done
```

Try one task first. The controls check the reference, untouched starter and each fault. A faulty implementation must compile, pass the project's own tests and fail the hidden behavior tests.

```sh
node evals/compare.ts --out sample --controls --tasks operation-error
node evals/compare.ts --out sample --tasks operation-error --models haiku,sonnet,luna
node evals/report.ts --out sample
```

For all tasks, omit `--tasks` and choose an unused output name for the study. Use a new output name when changing a shared fixture, grader or runner. Allow up to 5 GiB per active trial plus Docker overhead. Run the live Studio, MCP and multi-host cases one at a time on memory-constrained hosts.

```sh
node evals/compare.ts --out study-01 --controls
node evals/compare.ts --out study-01 --models haiku,sonnet,luna --jobs 1
node evals/report.ts --out study-01
```

- `--tasks` accepts a comma-separated list of directory names. `--condition docs` or `--condition no-docs` selects one side. Without a condition, model runs alternate which side goes first by model and task. Controls use the docs side by default.
- `--prepare` only builds images. Model runs default to one worker per selected model. A subscription error pauses that model. Resume with the same command after the account is available. Existing attempts remain on disk. The first graded result for the same task files, docs bundle and model counts, including a failure.
- The runner pins the shared project states, grading files and client code in `shared-inputs.json`. Resume with the same files and runtime. Start a new output directory for changed shared inputs. Changing a task invalidates its old grades and controls.
- If a verifier failed after saving a completed source submission, use `node evals/compare.ts --out sample --tasks operation-error --models haiku --condition docs --regrade 1`. The final number selects the original attempt. This restores the submitted patch and tool trace in the original project image with the same memory limit. It makes no model call. A patch cannot restore live services, MCP writes or the local installation in the mileage task (C14). These trials require fresh projects.
- The runner builds this checkout’s docs using the CLI docs builder in a temporary directory. It overlays the result in the docs image and removes docs, skill files, pointers and store copies from the other image **after** the task installs its dependencies. The stripped container also disables pnpm store integrity verification so those files stay removed. Both sides get clean Git histories, the same request and the same project tools. Only tasks that involve Studio or reactor-mcp receive the additional live MCP connection.
- `evals/.runs/<out>/comparison.html` shows the task matrix. `trials.csv` and `controls.csv` link results to evidence directories. `comparison.json` and `comparison.md` contain the results and method. When a run holds multiple bundles, pass `--docs-hash` to `report.ts`. Raw logs include agent commands and trial project data. Review them before sharing.
- `paired-differences.csv` lists every matched task where a client passed in only one condition. It shows which condition passed, what failed in the other one and which mapped pages the client with docs referenced. The last two columns point to the original evidence for each side.
- `breakdown.csv` groups matched pairs by primary section and tier. Each task contributes to one section, even when it references several pages. The report lists empty commands and failures with no file changes for diagnosis. A live service can change without producing a patch.
- The page reference table counts a matched task once per client in the docs condition. The primary page takes precedence over supporting pages. Use the matrix filters to inspect failures with and without a mapped page path. The parser handles literal paths, simple shell directory assignments, changes of directory and globs. The report expands globs against the bundle saved with the trial. Indirect reads may be missing.
- Compare median client time and tool calls within each model on tasks it passed in both conditions. This avoids treating a quick failure as time saved. Client time includes tool use and excludes verification. Concurrent runs share machine resources.
- To report separate task groups together, run `node evals/report.ts --out main --include partner`. Both directories must hold the same docs bundle. The report refuses overlapping tasks, including a task with one condition in each run. Keep each task’s controls and all six model trials together.
- In the trial export, `launch_attempt` and `launch_shared_hash` refer to the original submission. `attempt` and `shared_hash` refer to the selected grade, which can be a replay. If a client’s two conditions use different launcher hashes, the report excludes that task. For early trials that recorded memory and runtime separately, it accepts a pair only if both arms have launch records. The report also shows scores for tasks with all six launch hashes when those early trials are present.
- The main comparison uses the same tasks for all three models. A task needs every control and all six valid grades. Missing, skipped or broken grading runs, memory kills and interrupted clients stay ungraded. The report separates model errors from type-check failures, project-test failures and hidden behavior failures.
- D02 exercises the CLI and has no dedicated docs-next page. E01 exercises the last local Studio generator on `6.4.0-next.18` with a stored Work Order model. It requires a passing reference on that exact version. Both appear separately. The other 75 tasks run on `6.4.0-next.19`.
- The pairs describe outcomes for these CLI configurations with and without the installed docs, project pointers and any bundled skills. A single pair cannot identify why a model succeeded. The trials export lists every model for which the client supplied usage. Claude Code may use a helper model in addition to the requested model. A successful command naming a page is evidence of a path reference. It cannot show whether the model used or understood that page.

Run `node --test evals/tests/*.test.mjs` for the discovery, MCP evidence, controls, resume and pairing checks. Run `pnpm exec vitest run verify/evals.test.ts verify/evals-summary.test.ts` for the Academy contracts. Rebuild the index with `node evals/catalog.ts > evals/TASKS.md` after editing task metadata.

To check the actual offline project tools in both images without calling either model provider, run these commands after building the first base.

```sh
node evals/compare.ts --out tools --prepare --tasks add-operation
node --test evals/tests/project-tools.mjs
```

This smoke test edits a file and tries `pnpm exec` from a project copy that shares the original installation. The project shell sets `pnpm_config_verify_deps_before_run=false` to keep pnpm from replacing that installation before a command runs. Explicit installs still run offline. The test checks that the CLI remains executable and the docs stay in the intended condition.

The Reading List grader injects two faults to check the developer’s reducer tests. To exercise the other public imports of `defineDocumentModel`, run the following offline test. It checks a correct suite and one with no assertions through each entry point. The failure must come from an uncaught mutation.

```sh
node evals/compare.ts --out import-check --prepare --tasks document-model
node --test evals/tests/model-imports.mjs
```

The rest of this guide describes the existing Harbor runner. Its containers have network access. Keep those results separate from the offline subscription comparison.

## Set up

1. Install Docker and start it.
2. Install Harbor 0.28.0. It needs Python 3.12 or later:

   ```sh
   uv tool install harbor==0.28.0
   ```

   `run.ts` runs `harbor` from `PATH`. To use another binary, set `HARBOR_BIN`.

   On Windows, set `PYTHONUTF8=1` when you redirect Harbor's output to a file, or its progress spinner fails with `UnicodeEncodeError`. Harbor also fails on a path over 260 characters, so keep task names, wrong-solution names and the files in `solution/files/` short, and run from a checkout with a short path.
3. For the default packed source, run `pnpm install` and `pnpm build` at the repo root. `run.ts` stops when `clis/ph-cli/dist/docs/README.md` is missing.
4. For agent runs, make a Claude Code token with `claude setup-token`, and export it as `CLAUDE_CODE_OAUTH_TOKEN`. `run.ts` sets `CLAUDE_FORCE_OAUTH=true`, so Harbor's Claude Code agent uses the token and not an API key.

## Run

Run `run.ts` from `apps/academy` with Node 24:

```sh
node evals/run.ts --agent oracle
node evals/run.ts --agent broken
node evals/run.ts --source published --tier core --record
node evals/run.ts --source published --tier core --condition no-docs --record
```

| Option | Values | Default |
| --- | --- | --- |
| `--source` | `packed`: ph-cli and every workspace package, packed from this checkout. `published[=<tag or version>]`: `ph-cmd` and `@powerhousedao/ph-cli` from npm. | `packed`; `published` alone means `dev` |
| `--condition` | `docs`: the project as `ph init` leaves it. `no-docs`: see [The no-docs condition](#the-no-docs-condition). | `docs` |
| `--agent` | `claude-code`; `oracle` to run each task's `solution/solve.sh`; or `broken` to run each of its wrong solutions, see [Wrong solutions](#wrong-solutions) | `claude-code` |
| `--model` | A model ID for Claude Code | `claude-sonnet-5-5` |
| `--task` | A task name. Repeat it to run several. | Every task in `tasks/` |
| `--tier` | `core` or `advanced`: only the tasks of that tier. See [Tiers](#tiers). | Every tier |
| `--trials` | Attempts per task (Harbor's `-k`) | `3` for `claude-code`, `1` for `oracle` and `broken` |
| `--record` | Append the run to `evals/results.jsonl`. See [Read the results](#read-the-results). Only with `--agent claude-code`. | Off |
| `--concurrency` | Trials that run at the same time | `3` |
| `--smoke` | Run the setup smoke tasks in `base/smoke/` instead of `tasks/`. Only with `--agent oracle` or `broken`. See [Smoke tasks](#smoke-tasks). | Off |

Arguments after `--` go to `harbor run` unchanged.

Each run gets a directory in `evals/.runs/`, which git ignores. It holds:

- `dataset/`: the copy of the tasks that Harbor ran;
- `job/`: Harbor's job directory, with a directory of logs for each trial. The short name keeps trial logs under the 260-character path limit on Windows;
- `summary.json`: the Harbor job ID, the ph-cli version, the docs commit, `tasks` with the aggregates of each task, and `trials` with each trial's reward, the grader's reason, `docsLeft`, the agent's cost, output tokens, turns and run time when Harbor reports them, `docsReached`, `pages` and `shape`.

`run.ts` prints each trial and each task's aggregates when it ends, and exits with Harbor's exit code.

In `tasks`, each task has:

| Field | Meaning |
| --- | --- |
| `trials`, `graded`, `passed` | Trials run; trials with a reward that measured the agent, which leaves out `docsLeft` trials and those where Harbor sets `reward_valid` false, such as after an API or usage-limit error; and graded trials with reward 1 |
| `passAt1` | `passed / graded`: the chance that one attempt passes |
| `passAll` | pass^k: every graded trial passed |
| `medianTurns`, `medianCostUsd`, `medianSeconds` | Medians over the graded trials that report them. `medianSeconds` is the agent's run time, without setup and grading. |

Each trial has:

- `pages.opened`: every docs page the agent read with Claude Code's Read tool, or named by its file in a Bash command such as `cat`. A page in a directory the agent `cd`'d into and read by a relative path doesn't count.
- `pages.listedOpened` and `pages.listedNotOpened`: the task's `[metadata] pages`, split by whether the agent opened them.
- `shape`, which the reward ignores:
  - `ranPhGenerate`: a Bash command ran `ph generate`;
  - `codegenFilesEdited`: files that carry codegen's "do not edit" banner and that the agent changed with Edit or Write, not through codegen. It leaves out the module aggregates that also take entries by hand, such as `processors/connect.ts` and `subgraphs/index.ts` (`MODULE_AGGREGATES` in `summary.ts`);
  - `legacyFiles`: changed files in a form that 6.4 removes: a `document-models/<name>/<name>.json` specification, a file under a model's `gen/`, or a subgraph that `extends BaseSubgraph`.

`pages`, `ranPhGenerate` and `codegenFilesEdited` come from the agent's trajectory (`agent/trajectory.json`), so they are null for the oracle and when Harbor writes no trajectory. `codegenFilesEdited` and `legacyFiles` come from files that `base/test.sh` writes to the trial's `verifier/` directory. They are null when a task has its own `tests/test.sh` that doesn't write them.

A trial's reward is 1 or 0. The grader writes the reason to the trial's `verifier/test-stdout.txt`, and `summary.json` copies it to `reason`. A no-docs trial whose container still held docs gets reward 0 and `docsLeft: true`. It measured nothing, so leave it out of the results.

### What a run does

1. It builds the base image from `base/Dockerfile`: Node 24, pnpm, `ph-cmd` installed globally, a project made with `ph init`, and the [UI harness](#render-an-editor) in `/opt/ph-evals/ui`.
   - Packed: `run.ts` starts `test/package-e2e/scripts/serve-registry.ts`, which runs a local npm registry on port 8080 and publishes every workspace package to it under the `dev` tag. The image installs from that registry at `host.docker.internal:8080`. The registry stays up until the run ends, because agents install packages from it too.
   - Published: the image installs `ph-cmd` at the version the tag resolves to on npm, and `ph init` installs the matching ph-cli.
2. For `no-docs`, it builds a second image that runs `base/strip-docs.sh`.
3. It builds the image of each starting state the tasks start from. See [Starting states](#starting-states).
4. It copies `tasks/` into the run directory and points each task's `FROM ph-evals-<state>` at that state's image. It adds a last step to each Dockerfile that points `refs/ph-evals/start` at the starting commit, which `base/test.sh` diffs against. Each task gets the grader kit in `tests/grader-kit/` and `solution/grader-kit/`, and each task without its own `tests/test.sh` gets `base/test.sh`, which copies the kit next to the hidden tests. A task with its own `tests/test.sh` must copy `/tests/grader-kit/` itself.
5. It runs `harbor run` with `--trials` attempts per task (`-k`).
6. It reads each trial's result and trajectory, and searches the agent's logs for `dist/docs`, `npm pack` and `academy.vetra.io`.

### Warnings for packed mode

- The registry takes port 8080. It kills any process listening on that port when it starts.
- Publishing rewrites the root `.npmrc` with the registry's address and a token, and restores it when publishing ends. If the publish is killed, check `.npmrc` and `.npmrc.publish-ws.bak` at the repo root.
- Run one packed `run.ts` at a time. Two packed runs fight over port 8080 and over the `ph-evals-*:packed` images.
- After a source change, run `pnpm build` again. The registry publishes the packages' `dist/` directories as they are.

## The no-docs condition

`base/strip-docs.sh` removes:

- every `ph-cli/dist/docs` directory on the filesystem, because pnpm's store holds a second copy, and the pages' contents in pnpm's content-addressed store;
- `.claude/skills/` and `.agents/skills/`, when the installed version writes them;
- the Powerhouse block in `AGENTS.md`;
- the "Docs" section of the project's `README.md`;
- the project's git history. It starts over from one commit of what remains, because an agent can read removed skills back with `git show` and see the removed `AGENTS.md` block in `git diff`. Both happened in the first trials.

With the pages' files gone from its store, pnpm fetches ph-cli again on the next install, such as the one `ph generate processor` runs, and the pages come back. So the script also turns off pnpm's `verify-store-integrity`. The cost: in the no-docs condition, a full relink of ph-cli, such as `rm -rf node_modules && pnpm i` or `pnpm i --force`, fails on the missing files. Look for `ENOENT` in a no-docs trial that scores 0.

`base/test.sh` checks the condition first. When a file under a `ph-cli/dist/docs/` directory exists, a page's content is back in pnpm's store, or the git history holds a skill, the trial gets reward 0 and the reason, and `summary.json` marks it `docsLeft`, because it measured nothing.

The network stays public, because agents install packages and Harbor downloads Claude Code into each container. A no-docs agent can still fetch the docs: `npm pack @powerhousedao/ph-cli` brings the pages back, and `academy.vetra.io` serves them. The log search in step 5 records whether an agent did, in `summary.json` under `docsReached`. It matches text anywhere in the trajectory, so a hit means "look at this trial", not "the agent read the docs". In the docs condition, `dist/docs` in the logs is expected.

## The task contract

```text
tasks/<name>/
  instruction.md          the user's request, in the user's words
  task.toml               timeouts, ID, goal, tier, scope and docs mapping
  environment/Dockerfile  FROM ph-evals-<state>, plus anything the task adds
  solution/solve.sh       the oracle
  solution/broken/*.sh    wrong solutions, which must score 0
  tests/test.sh           optional: the grader's entry point, base/test.sh by default
  tests/*.test.ts         hidden Vitest tests
```

- `base/test.sh` writes 1 or 0 to `/logs/verifier/reward.txt`. Before it grades, it writes the code-shape files: `changed-files.txt` (changed since `refs/ph-evals/start`), `codegen-owned.txt` and `legacy-files.txt`. It runs `pnpm run tsc` and `pnpm test` in `/app/project`, then copies `tests/*.ts` and `tests/grader-kit/` into `/app/project/eval-grader/` and runs the `.test.ts` files with the project's Vitest. Both Vitest runs allow 60 seconds a test, because trials share the machine and a cold start can pass Vitest's 5-second default.
- `task.toml` sets no `environment_mode`, so the verifier runs in the agent's container and sees the project the agent left. Don't copy the `environment_mode = "separate"` that `harbor tasks init` writes.
- Each task records a unique `id`, a short `goal`, a `scope` and a main page in `primary` when one exists. The CLI-only task omits `primary`. A task with `requires_version` is skipped outside that published release. Explicitly requesting it on another release fails early.
- `[metadata] tier` is `core` or `advanced`. See [Tiers](#tiers). `pnpm verify` checks that every task sets it.
- `[metadata] pages` lists the docs pages the task exercises, as page IDs: the path in `docs-next/` without number prefixes and `.md`, such as `document-models/add-operations`. `pnpm verify` checks that each page exists. Harbor doesn't read the list.
- `instruction.md` names everything the grader checks, such as the `books` query or the `book_counts` table. A hidden test that checks an unnamed identifier measures guessing, not the docs.
- The hidden tests find the agent's code the way the host does where they can. The subgraph test passes `subgraphs/index.ts` to `extractSubgraphs` from `@powerhousedao/reactor-api`, so it finds a `Subgraph` class and a legacy `BaseSubgraph` class alike. The processor test reads `processorFactoryBuilders` in `processors/switchboard.ts`. Neither depends on a class name.

The `subgraph` test builds each subgraph with the kit's stub host: stub host arguments and an admin caller. It runs the query against a stub read client. It doesn't start Switchboard. A subgraph that needs more of the host than the read client (`request.clients.read` in a `Subgraph` resolver, `ctx.clients.read` in a legacy one) and the `assertCan*` methods fails it.

The `processor` test creates three drives in an in-memory reactor. It captures real deliveries, including both the child relationship and the file entry for each reading list. It then sends the batches twice through each registered processor’s filters. Only `documentId` honours `"*"`. Each namespace must hold exactly one row for its own drive, including the empty drive. The test accepts processors that track membership from operations or query it through the host.

The `document-model` test runs the tests in `document-models/reading-list/` three more times, through `mutants.config.ts`: an independent Vitest configuration with `reducer-mutants.ts` as a setup file. That file wraps each reducer declared with `defineDocumentModel`, and breaks every call that adds one book to `books`. The tests must pass when nothing is broken, and fail when the book isn't added and when its title and author are swapped. Each fault must reach the reducer and fail an assertion. A crash or a missing test earns no credit.

`base/test.sh` copies every `.ts` file in `tests/` into `eval-grader/`, so a hidden test can bring helper files. The verifier runs the supplied `.test.ts` files under its own Vitest configuration. It checks the JSON report against the expected file list and assertion statuses. A missing project deliverable fails the task. Empty, skipped or incomplete verifier suites invalidate the grade.

## Starting states

A task's Dockerfile starts `FROM ph-evals-<state>`. `run.ts` builds each state once per run, for the run's source and condition, and tags it `ph-evals-<state>:<source>[-no-docs]`.

| State | Image |
| --- | --- |
| `project` | The project as `ph init` leaves it: the base image, or its no-docs copy |
| `reading-list` | `states/reading-list/`: the project with the Reading List model committed. Each book has an `id` (OID), a `title` and an `author`, and `ADD_BOOK` takes all three. |
| `expense-lines` | An expense report with named line items for receipt uploads and status queries. |
| `live-project` | A fresh local project whose entrypoint seeds service data for this trial. |
| `depots` | A route model and two depots with deliberately similar dispatch data. |

To add a state, add `states/<name>/Dockerfile` that starts `FROM ph-evals-<state>` from another state, with the files it copies beside it. `base` and `project` are reserved names. `run.ts` and `pnpm verify` check that each state starts from a state that exists, with no cycle. Commit the state in the image, so the agent's changes show in `git diff`.

## Grader kit

`base/grader-kit/` holds setups the hidden tests share. A test imports them from `./grader-kit/<file>.js`.

| File | Setup | Used by |
| --- | --- | --- |
| `model.ts` | Model only: `apply` actions to a new document, `replay` them keeping each operation's `resultingState`, and read `operationErrors` | `document-model`, `subgraph`, `add-state-field`, `add-operation`, `update-optional-fields`, `operation-error`, `migrate-project`, `add-a-version`, `editor-list-and-add`, `base/smoke/ui` |
| `stub-host.ts` | Stub subgraph host: `stubReadClient` over given documents, an admin caller for the `assertCan*` methods, `instantiateSubgraph`, and `executableSchema`, which declares as a scalar each type the typeDefs use without defining, as Switchboard's scalars such as `OID` | `subgraph`, `subgraph-mutation`, `migrate-project` |
| `processor-host.ts` | Stub processor host: `createTestRelationalDb`, `module.read` over the drives and their documents, the `document-indexer` and `document-view` read models, the reactor's filter matching and its delivery to every drive's processors | `processor` (filter only), `api-timesheets.ts` |
| `host-check.ts` | `checkProjectHost` and `loadProjectHost`: `checkHost` and `loadHost` from `@powerhousedao/host-core` on the project | `drive-app`, `connect-page`, `switchboard-config` |
| `reactor.ts` | `startReactor`: an in-memory reactor with the project's document models and the drive model, without a signer. It creates drives and documents legacy-signed. Pass a document from a model's `createDocument` through `legacyDocument` before `drives.addFile`, or the reactor refuses its unsigned actions. | `subgraph-mutation` |
| `ui.ts` | [Render an editor](#render-an-editor) with the project's registered models and a local reducer | `editor-list-and-add`, `field-desktop`, `migrate-invoice-module`, `base/smoke/ui` |
| `client-editor.ts` | Run the editor with a document cache, deferred reads and writes, and a way to switch the open document | `decision-history`, `drop-receipt`, `trip-expenses` |
| `switchboard.ts` | Live Switchboard: `startSwitchboard`, see [Run Switchboard](#run-switchboard) | `graphql-client`, `base/smoke/switchboard` |
| `vetra.ts` | Live Vetra: `connectMcp` and `vetraGraphqlUrl`, see [Read what the agent wrote through reactor-mcp](#read-what-the-agent-wrote-through-reactor-mcp) | `mcp-create-documents`, `base/smoke/vetra` |
| `graphql.ts` | `graphql`, and over the reactor subgraph, `createDocument`, `readDocument` and `driveDocuments`, given a `/graphql` URL | `graphql-client`, `mcp-create-documents`, `base/smoke/switchboard`, `base/smoke/vetra` |

`base/kit-smoke/kit.test.ts` checks `model.ts`, `stub-host.ts`, `processor-host.ts`, `host-check.ts` and `reactor.ts` outside a task's grader. The smoke tasks in `base/smoke/` check the other four. After you change the kit, run it in a state image from a published run, from `apps/academy`. In Git Bash on Windows, prefix it with `MSYS_NO_PATHCONV=1`. A cold start can take more than Vitest's 5-second default, as in `base/test.sh`, so the command allows 60 seconds a test.

```sh
docker run --rm -v "$PWD/evals/base:/base:ro" ph-evals-reading-list:published-<version> \
  bash -c 'cd /app/project && mkdir eval-grader && cp -R /base/grader-kit /base/kit-smoke/kit.test.ts eval-grader/ && pnpm exec vitest run eval-grader --testTimeout=60000'
```

`processor-host.ts` copies the reactor's `matchesFilter`, because the hidden tests run with the project's dependencies. If the reactor changes how it matches filters, change the copy.

## Setups that render an editor or run a host

Use the cheapest setup that can see the mistake you grade. A stub host or the model alone costs nothing beyond Vitest. Use one of these setups only when the task's result exists only in a rendered editor, in a running Switchboard, or in Vetra's storage.

| Setup | Use it when | Verifier time it adds |
| --- | --- | --- |
| UI harness, `ui.ts` | The task changes an editor, and the grader must see its text or use its controls | Under 10 seconds. The whole hidden test took 2 seconds in a Harbor trial, and 4 to 9 seconds in containers started by hand on a busy machine. |
| Live Switchboard, `switchboard.ts` | The agent's code is a client that calls Switchboard, such as a script that sends GraphQL | About a minute on 6.3: 40 to 45 seconds to start Switchboard, a few seconds to write and read, and up to 20 to stop it. On 6.4, about 10 seconds more for each `ph-cli mutate` that `createDocument` runs, two per document with actions: the smoke's hidden test took 104 seconds. |
| Live Vetra, `vetra.ts` | The agent changes documents through the `reactor-mcp` tools, and the grader reads them afterwards | Under a second when the Vetra that reactor-mcp started still runs, as it did in every Harbor trial. About 45 seconds when the grader has to start it again. |

The times come from the smoke tasks on a Windows host with Docker Desktop, while other trials ran. `base/test.sh` adds its own 15 to 30 seconds for `pnpm run tsc` and the project's tests.

### Render an editor

Connect supplies the selected document and registers the available models. Both editor helpers reproduce those steps so a component can use its props or `useSelectedDocumentOfType`. The UI smoke task exercises the hook. For a test that switches documents or delays an operation, use `editorSession` in `client-editor.ts` with the model and the initial documents.

`renderEditor(Editor, document, reducer)` renders the editor as Connect does: inside `PHStoreProvider` with a store from `createPHStore()`, and inside `EditorDocumentProvider`, with `document` and `dispatch` as props. Its `dispatch` runs each action through `reducer` and renders the editor again with the new document. It calls `onErrors` with an error per operation the reducer rejected, then `onSuccess`. It returns Testing Library's render result with `user` from `@testing-library/user-event`, `dispatched`, every action the editor dispatched, and `document()`, the document after them. `ui.ts` also exports `screen`, `within` and `waitFor`.

- Start the test file with `// @vitest-environment happy-dom`. Vitest then loads the editor's modules with browser conditions, as Connect does.
- `base/Dockerfile` installs happy-dom and Testing Library from `base/ui-harness/` in `/opt/ph-evals/ui`, outside the project, so the agent's dependencies don't change. Testing Library uses the project's React through links. `base/test.sh` links `/opt/ph-evals/ui/node_modules` to `/app/node_modules` after the project's own checks, so only the hidden tests resolve it. A task with its own `tests/test.sh` must make the same link.
- Import the editor's `editor.tsx` itself, as `../editors/<id>/editor.js`. The scaffold's `DocumentToolbar` renders in the harness.

### Run Switchboard

`startSwitchboard()` runs `ph-cli run switchboard dev` in the project on a free port with `--strictPort`, and resolves once `/ready` answers. It returns `graphqlUrl`, `origin` and `stop()`. `stop()` sends SIGINT to the process group, as Ctrl-C does, and kills the group after 20 seconds.

- The dev verb loads the project's source, so Switchboard serves the agent's document models and subgraphs without a build.
- Switchboard keeps its storage in a new temporary folder, through `PH_USER_DATA_DIR`. It starts with no documents, and a Switchboard or Vetra that the agent left running keeps its own port and storage.
- Start it in `beforeAll` with a timeout of a few minutes, and stop it in `afterAll`. Vitest's hook timeout is 10 seconds by default.
- Write the documents the grader needs with `createDocument` from `graphql.ts`. It creates the document in a drive, such as `powerhouse`, the drive of `hosts/switchboard/host.js`, names it, and runs the actions in order. A 6.3 Switchboard signs unsigned actions, so `createDocument` sends them over GraphQL. A 6.4 Switchboard refuses them with `UNSIGNED_WRITE`, so `createDocument` then runs the project's `ph-cli mutate`, which signs them as an anonymous pseudonym. Give the test that calls it a timeout of a few minutes.
- `ph run switchboard --stop` doesn't stop it: it looks for `.ph/run/switchboard.json`, but `ph init` names the host `<project name>-switchboard`, and the run record takes the host's name.

### Read what the agent wrote through reactor-mcp

For the requests that explicitly require writes through MCP, the verifier checks the final drive, document and actions. The subscription proxy records completed calls. Harbor provides its trajectory after grading, so `summary.ts` completes the tool check. A missing required trace leaves the observation ungraded. A completed trace lacking the required write fails.

The agent reaches the tools as a person's Claude Code does: Claude Code starts the project's `mcp` script from `.mcp.json`, and the first tool call starts Vetra in the background. Vetra outlives the agent, so it usually still runs when the verifier starts.

- `vetraGraphqlUrl()` returns the `/graphql` URL of the project's Vetra from `.ph/vetra-runtime.json`. When that Vetra doesn't answer `/ready`, it calls `getDrives` through the `mcp` script, which starts Vetra again on the same storage in `.ph/`. Give the test a timeout of a few minutes for that case.
- Read the drive with `driveDocuments(url, drive, type)` from `graphql.ts`. The project's drive has the slug `powerhouse` and the project's name. `findDocuments` takes a drive's id, not its slug, so `driveDocuments` reads the drive first.
- An oracle calls the tools as the agent does, with `connectMcp()`: `call(tool, args)` returns the tool's result. `run.ts` copies the grader kit into `solution/grader-kit/` too, and `vetra.ts` imports only Node modules, so the oracle can be a `.ts` file that Node runs and that imports `./grader-kit/vetra.ts`. See `base/smoke/vetra/solution/seed.ts`.
- The first tool call waits for Vetra, about a minute in a trial. That time counts against the agent's timeout, not the verifier's.

### Smoke tasks

Each setup has a smoke task in `base/smoke/`, with an oracle that must score 1 and a wrong solution that must score 0. They aren't in `tasks/`, so no tier and no agent run reaches them. `--smoke` runs them in place of `tasks/`, with `--agent oracle` or `--agent broken` only:

```sh
node evals/run.ts --source published --smoke --agent oracle
node evals/run.ts --source published --smoke --agent broken
```

Run both after you change one of these setups. A smoke task is also a worked example of its setup for a new task.

## Wrong solutions

Each task has wrong solutions in `solution/broken/`: scripts that leave a mistake the grader must catch. Each one is a plausible mistake, such as a processor that skips the drive membership check, and says in a comment what it does wrong. A wrong solution must fail the hidden test, not only `tsc`, or it shows nothing about the grader.

`--agent broken` makes a task of each wrong solution, named `<task>-broken-<name>`, and runs it as Harbor's oracle. In that task, `solution/solve.sh` is the wrong solution and `solution/oracle.sh` is the task's oracle, so a wrong solution can run `bash /solution/oracle.sh` and then change one thing. `run.ts` exits with 1 when the hidden test passes any of them, or when one fails an earlier check, such as `tsc`, instead. It can't tell a grader that rejects the wrong solution from a grader that crashes, so a green run means something only next to a green `--agent oracle` run from the same source. It reads the reason that `base/test.sh` writes, so a task with its own `tests/test.sh` must write the same reason when its hidden test fails.

```sh
node evals/run.ts --source published --agent broken --task processor
```

## Add a task

1. Copy `processor/`, and rename the copy:

   ```sh
   cp -R evals/tasks/processor evals/tasks/my-task
   ```

   Pick its starting state in `environment/Dockerfile`, such as `FROM ph-evals-project` or `FROM ph-evals-reading-list`. See [Starting states](#starting-states).

2. Write `instruction.md`. Set the metadata fields described in [the task contract](#the-task-contract). Regenerate the catalog.
3. When the task needs more than a state gives, add it after the `FROM` line in `environment/Dockerfile`, and commit it in the image, so the agent's changes show in `git diff`. When a second task would need the same setup, make it a state instead.
4. Write the oracle in `solution/solve.sh`. Files that it copies go in `solution/files/`. Harbor copies `solution/` to `/solution/` in the container before it runs the oracle.
5. Replace `tests/grader.test.ts`, with the [grader kit](#grader-kit) where it fits. Add a `tests/test.sh` only when the task needs checks that `base/test.sh` doesn't make.
6. Run the oracle, and check that the task scores 1:

   ```sh
   node evals/run.ts --source published --agent oracle --task my-task
   ```

7. Write at least one wrong solution in `solution/broken/`, and check that each one scores 0. See [Wrong solutions](#wrong-solutions).

   ```sh
   node evals/run.ts --source published --agent broken --task my-task
   ```

## Tiers

Each task is `core` or `advanced`, in `[metadata] tier`.

- **Core** tasks cover frequent actions such as creating a document model. Report the reward in both conditions. When both pass, time, turns and use of deprecated APIs can help explain the work involved.
- **Advanced** tasks test decisions such as handling retries, preserving access boundaries and upgrading existing data. A plausible implementation can compile and still violate the requirement.

Assign tiers before running the comparison. Keep exploratory trials in a separate output directory. Selecting tasks by their no-docs score and then reusing that score biases the comparison. Include all tasks that meet the stated control and pairing criteria, even if all models solve them without docs. Investigate the agent submission, fixture, runtime and relevant pages before attributing a failure.

The expanded suite contains 40 core tasks and 37 advanced tasks. The original baseline below provides historical context. Its verifier and CLI differ from the current comparison.

### Core baseline

The core baseline uses ph-cli 6.3.0-dev.28, Claude Code with `claude-sonnet-5-5`, and 3 trials per task in each condition. The runs are the two lines in `results.jsonl` with `runId` starting `2026-12-18T08-21-27` (docs) and `2026-12-18T09-05-02` (no-docs).

**Results.** With docs, 17 of 18 core tasks pass every trial. Without docs, 15 of 18 do.

**Failures with docs.** One trial of `editor-list-and-add` failed, labelled `docs wrong`. It followed `editors/components-and-styling` and built the form with `Form` and `TextField`. `TextField` remounts its input on every re-render, so the editor's own `SET_NAME` wiped the typed title (PH-311).

**Failures without docs.** All are labelled `agent`, except one `env` trial (Claude Code's download failed) that went ungraded:

- `add-a-version`: the agent skipped `ph generate`, so version 1 isn't registered.
- `document-model`: the agent created the model through reactor-mcp, which writes the legacy form.
- `processor`: the processor has no drive-membership check.

No no-docs trial reached the docs or kept them (`docsReached` and `docsLeft` are empty).

| Task | pass^3 with docs | Passed with docs | Passed without docs | Median turns, with / without |
| --- | --- | --- | --- | --- |
| `add-a-version` | yes | 3/3 | 0/3 | 9 / 11 |
| `add-operation` | yes | 3/3 | 3/3 | 5 / 7 |
| `add-state-field` | yes | 3/3 | 3/3 | 6 / 9 |
| `connect-page` | yes | 3/3 | 3/3 | 6 / 15 |
| `document-model` | yes | 3/3 | 1/3 | 8 / 16 |
| `drive-app` | yes | 3/3 | 3/3 | 8 / 9 |
| `editor-list-and-add` | no | 2/3 | 3/3 | 6 / 5 |
| `graphql-client` | yes | 3/3 | 3/3 | 7 / 12 |
| `mcp-create-documents` | yes | 3/3 | 3/3 | 10 / 8 |
| `migrate-project` | yes | 3/3 | 3/3 | 7 / 9 |
| `operation-error` | yes | 3/3 | 3/3 | 5 / 7 |
| `processor` | yes | 3/3 | 0/3 | 19 / 14 |
| `seed-drive` | yes | 3/3 | 3/3 | 11 / 12 |
| `subgraph` | yes | 3/3 | 3/3 | 8 / 20 |
| `subgraph-mutation` | yes | 3/3 | 3/3 | 8 / 23 |
| `switchboard-config` | yes | 3/3 | 2/2 | 9 / 16.5 |
| `test-a-model` | yes | 3/3 | 3/3 | 6 / 10 |
| `update-optional-fields` | yes | 3/3 | 3/3 | 5 / 8 |

## Read the results

`--record` appends one JSON line per run to `evals/results.jsonl`. Commit the file, so results stay comparable across versions. A run where Harbor exits with an error, or that has no trials, isn't recorded. A line holds:

- `recordedAt`, `runId`, `jobId`;
- `source`, `phCliVersion`, and `docsCommit`: the checkout's `HEAD` for `packed`, which doesn't show uncommitted docs-next edits, or the commit of the `v<version>` tag for `published`, null when the tag isn't in the local clone;
- `condition`, `agent`, `model`, `tier`, `k`;
- `tasks`, the aggregates of each task;
- `trials`, as in `summary.json`, with a `label` on each trial that failed or measured nothing.

`label` sorts a failure for triage: `docs missing`, `docs wrong`, `page not found`, `agent`, `grader` or `env`. `run.ts` fills in `env` when the trial isn't graded, and `page not found` when the agent had the docs and its trajectory shows it opened none of the task's pages. An agent timeout is graded, so it gets no label from `run.ts`. It leaves `null` for a person to set after reading the trajectory. Set it in the line itself.

To compare the conditions, take two lines with the same `phCliVersion`, `model` and `k`, one for each condition, and compare each task's `passAt1`, `passAll` and medians. Results with different graders are not comparable. When a grader changes, run the tasks again before you compare.

Read the trials of a failed task in this order: `label`, then `pages.listedNotOpened` (did the agent find the page?), then `shape.legacyFiles` (did it follow outdated knowledge?), then the trajectory in the job directory.
