# Docs evals

These evals measure whether a coding agent completes Powerhouse tasks with the docs that `@powerhousedao/ph-cli` installs in `dist/docs/`, and without them. Each task is a [Harbor](https://github.com/laude-institute/harbor) task: an instruction, a Docker image with a Powerhouse project, an oracle solution, and a grader.

| Task | Starts from | The agent must | The grader checks |
| --- | --- | --- | --- |
| `document-model` | The project as `ph init` leaves it | Create the `reading-list` model with `ADD_BOOK` and reducer tests | `pnpm run tsc`, `pnpm test`, and a hidden test that dispatches `ADD_BOOK`, then runs the tests in `document-models/reading-list/` with `ADD_BOOK` broken and expects them to fail |
| `subgraph` | The project with the `reading-list` model | Add a subgraph with a `books` query | The same, and a hidden test that runs the `books` query against a reading list with two books |
| `processor` | The project with the `reading-list` model | Add a relational processor that counts books per drive | The same, and a hidden test that feeds the `ADD_BOOK` operations of two drives to the processors of both drives and reads the `book_counts` table |

## Set up

1. Install Docker and start it.
2. Install Harbor 0.28.0. It needs Python 3.12 or later:

   ```sh
   uv tool install harbor==0.28.0
   ```

   `run.ts` runs `harbor` from `PATH`. To use another binary, set `HARBOR_BIN`.
3. For the default packed source, run `pnpm install` and `pnpm build` at the repo root. `run.ts` stops when `clis/ph-cli/dist/docs/README.md` is missing.
4. For agent runs, make a Claude Code token with `claude setup-token`, and export it as `CLAUDE_CODE_OAUTH_TOKEN`. `run.ts` sets `CLAUDE_FORCE_OAUTH=true`, so Harbor's Claude Code agent uses the token and not an API key.

## Run

Run `run.ts` from `apps/academy` with Node 24:

```sh
node evals/run.ts --agent oracle
node evals/run.ts --agent broken
node evals/run.ts --source published --condition no-docs
```

| Option | Values | Default |
| --- | --- | --- |
| `--source` | `packed`: ph-cli and every workspace package, packed from this checkout. `published[=<tag or version>]`: `ph-cmd` and `@powerhousedao/ph-cli` from npm. | `packed`; `published` alone means `dev` |
| `--condition` | `docs`: the project as `ph init` leaves it. `no-docs`: see [The no-docs condition](#the-no-docs-condition). | `docs` |
| `--agent` | `claude-code`; `oracle` to run each task's `solution/solve.sh`; or `broken` to run each of its wrong solutions, see [Wrong solutions](#wrong-solutions) | `claude-code` |
| `--model` | A model ID for Claude Code | `claude-sonnet-5-5` |
| `--task` | A task name. Repeat it to run several. | Every task in `tasks/` |
| `--concurrency` | Trials that run at the same time | `3` |

Arguments after `--` go to `harbor run` unchanged.

Each run gets a directory in `evals/.runs/`, which git ignores. It holds:

- `dataset/`: the copy of the tasks that Harbor ran;
- `jobs/<run>/`: Harbor's job directory, with a directory of logs for each trial;
- `summary.json`: the Harbor job ID, and for each task the reward, the grader's reason, `docsLeft`, the agent's cost, output tokens and turns when Harbor reports them, and `docsReached`.

`run.ts` prints the same summary when it ends, and exits with Harbor's exit code.

A trial's reward is 1 or 0. The grader writes the reason to the trial's `verifier/test-stdout.txt`, and `summary.json` copies it to `reason`. A no-docs trial whose container still held docs gets reward 0 and `docsLeft: true`. It measured nothing, so leave it out of the results.

### What a run does

1. It builds the base image from `base/Dockerfile`: Node 24, pnpm, `ph-cmd` installed globally, and a project made with `ph init`.
   - Packed: `run.ts` starts `test/package-e2e/scripts/serve-registry.ts`, which runs a local npm registry on port 8080 and publishes every workspace package to it under the `dev` tag. The image installs from that registry at `host.docker.internal:8080`. The registry stays up until the run ends, because agents install packages from it too.
   - Published: the image installs `ph-cmd` at the version the tag resolves to on npm, and `ph init` installs the matching ph-cli.
2. For `no-docs`, it builds a second image that runs `base/strip-docs.sh`.
3. It copies `tasks/` into the run directory and points each task's `FROM ph-evals-base` at the image. Each task without its own `tests/test.sh` gets `base/test.sh`. The `subgraph` and `processor` tasks get the reading-list model from `tasks/document-model/solution/files/` as `environment/files/`, as `SHARED_FILES` in `run.ts` lists.
4. It runs `harbor run` with one attempt per task (`-k 1`).
5. It reads each trial's result and searches the agent's logs for `dist/docs`, `npm pack` and `academy.vetra.io`.

### Warnings for packed mode

- The registry takes port 8080. It kills any process listening on that port when it starts.
- Publishing rewrites the root `.npmrc` with the registry's address and a token, and restores it when publishing ends. If the publish is killed, check `.npmrc` and `.npmrc.publish-ws.bak` at the repo root.
- Run one packed `run.ts` at a time. Two packed runs fight over port 8080 and over the `ph-evals-base:packed` image.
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
  task.toml               timeouts and [metadata] pages
  environment/Dockerfile  FROM ph-evals-base, plus the task's starting state
  solution/solve.sh       the oracle
  solution/broken/*.sh    wrong solutions, which must score 0
  tests/test.sh           optional: the grader's entry point, base/test.sh by default
  tests/*.test.ts         hidden Vitest tests
```

- `base/test.sh` writes 1 or 0 to `/logs/verifier/reward.txt`. It runs `pnpm run tsc` and `pnpm test` in `/app/project`, then copies `tests/*.test.ts` into `/app/project/eval-grader/` and runs them with the project's Vitest.
- `task.toml` sets no `environment_mode`, so the verifier runs in the agent's container and sees the project the agent left. Don't copy the `environment_mode = "separate"` that `harbor tasks init` writes.
- `[metadata] pages` lists the docs pages the task exercises, as page IDs: the path in `docs-next/` without number prefixes and `.md`, such as `document-models/add-operations`. `pnpm verify` checks that each page exists. Harbor doesn't read the list.
- `instruction.md` names everything the grader checks, such as the `books` query or the `book_counts` table. A hidden test that checks an unnamed identifier measures guessing, not the docs.
- The hidden tests find the agent's code the way the host does where they can. The subgraph test passes `subgraphs/index.ts` to `extractSubgraphs` from `@powerhousedao/reactor-api`, so it finds a `Subgraph` class and a legacy `BaseSubgraph` class alike. The processor test reads `processorFactoryBuilders` in `processors/switchboard.ts`. Neither depends on a class name.

The `subgraph` test builds each subgraph with stub host arguments and an admin caller, and runs the query against a stub read client. It doesn't start Switchboard. A subgraph that needs more of the host than the read client (`request.clients.read` in a `Subgraph` resolver, `ctx.clients.read` in a legacy one) and the `assertCan*` methods fails it.

The `processor` test builds the processors of each drive, and delivers the matching operations of every drive's documents to every one of them, as the reactor does. It matches filters as the reactor does too: only `documentId` honours `"*"`. It sends each operation with the `resultingState` the reactor sends: the document's state after that operation, with its `header`. A namespace may hold a row for every drive, but every row must be right.

The `document-model` test runs the tests in `document-models/reading-list/` three more times, through `mutants.config.ts`: the project's Vitest config with `reducer-mutants.ts` as a setup file. That file wraps each reducer declared with `defineDocumentModel`, and breaks every call that adds one book to `books`. The tests must pass when nothing is broken, and fail when the book isn't added and when its title and author are swapped. So a test that dispatches `ADD_BOOK` and asserts nothing fails the task.

`base/test.sh` copies every `.ts` file in `tests/` into `eval-grader/`, so a hidden test can bring helper files. Vitest runs only the `.test.ts` files.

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

   For a task that starts from the reading-list model, add it to `SHARED_FILES` in `run.ts`, as `processor` is. Otherwise replace the lines after `FROM ph-evals-base` in its `environment/Dockerfile`, which set up the model.

2. Write `instruction.md`, and set `pages` in `task.toml`.
3. In `environment/Dockerfile`, keep `FROM ph-evals-base` as the first instruction, and set up the starting state after it. Commit it in the image, so the agent's changes show in `git diff`.
4. Write the oracle in `solution/solve.sh`. Files that it copies go in `solution/files/`. Harbor copies `solution/` to `/solution/` in the container before it runs the oracle.
5. Replace `tests/grader.test.ts`. Add a `tests/test.sh` only when the task needs checks that `base/test.sh` doesn't make.
6. Run the oracle, and check that the task scores 1:

   ```sh
   node evals/run.ts --source published --agent oracle --task my-task
   ```

7. Write at least one wrong solution in `solution/broken/`, and check that each one scores 0. See [Wrong solutions](#wrong-solutions).

   ```sh
   node evals/run.ts --source published --agent broken --task my-task
   ```

## First results

2026-12-08, Claude Code with `claude-sonnet-5-5`, one attempt per task (`-k 1`), `--source published` (`@powerhousedao/ph-cli@dev`, 6.3.0-dev.18). The token was a subscription login's access token, not one from `claude setup-token`.

| Task | Docs | No docs |
| --- | --- | --- |
| document-model | 1 (0.15 USD, 9 turns) | 1 (0.15 USD, 19 turns) |
| subgraph | 1 (0.17 USD, 8 turns) | 1 (0.29 USD, 24 turns) |
| processor | 1 (0.36 USD, 18 turns) | 1 (0.11 USD, 11 turns) |

Harbor jobs:

- Docs: `64eb50e6-6c5a-4e03-bf32-7acf2e4d9ab6` (document-model, subgraph) and `a8593f73-c55f-4139-838e-8092b8ceb5f9` (processor).
- No docs: `85dfb34d-c16b-4d87-9b6e-3025729b28a3` (document-model, subgraph) and `556a3b01-4fea-4a39-be62-528d5222d0f5` (processor).

No no-docs trial reached the docs.

These six trials were graded before the graders took their current form. Since then, the document-model grader also requires tests that fail when `ADD_BOOK` is broken, the processor grader delivers every drive's operations to every drive's processors, the subgraph grader finds subgraphs with `extractSubgraphs` and accepts `extend type Query`, and the base image moved to 6.3.0-dev.19. In the no-docs subgraph and processor trials, the pages' text was also back in pnpm's store, because `ph generate` fetched ph-cli again during the trial; see [The no-docs condition](#the-no-docs-condition). The oracle scores 1 on every task with the current graders and images. Run the trials again before you compare new results with these.

The six numbers don't show a difference between the conditions. With one attempt per task, they can't. Without the docs, the agents took two to three times as many turns on document-model and subgraph.

The first runs found five defects in the evals, not in the agents. Each is fixed, and the affected trials ran again:

- **Processor grader, read models.** The processor grader returned nothing for `module.getReadModel(...)`. The docs tell readers to check drive membership with `document-indexer`, so a processor written from the docs failed. The grader now serves `document-indexer` and `document-view`.
- **Processor grader, drive operations.** The grader fed only the reading lists' operations. A processor that learns drive membership from the drive's `ADD_FILE` operations counted nothing. The grader now feeds each drive's operations first, as the reactor does.
- **Document-model grader.** It required a namespaced document type (`<namespace>/reading-list`), which the instruction doesn't ask for.
- **Subgraph grader.** It declared the `documentId` variable as `String!`, so an argument typed `ID!` failed. It now passes the ID inline.
- **The no-docs condition.** It left the docs in git: one agent read a removed skill back with `git show`, and another saw the removed `AGENTS.md` block in `git diff`. See [The no-docs condition](#the-no-docs-condition).
