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

Arguments after `--` go to `harbor run` unchanged.

Each run gets a directory in `evals/.runs/`, which git ignores. It holds:

- `dataset/`: the copy of the tasks that Harbor ran;
- `jobs/<run>/`: Harbor's job directory, with a directory of logs for each trial;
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

1. It builds the base image from `base/Dockerfile`: Node 24, pnpm, `ph-cmd` installed globally, and a project made with `ph init`.
   - Packed: `run.ts` starts `test/package-e2e/scripts/serve-registry.ts`, which runs a local npm registry on port 8080 and publishes every workspace package to it under the `dev` tag. The image installs from that registry at `host.docker.internal:8080`. The registry stays up until the run ends, because agents install packages from it too.
   - Published: the image installs `ph-cmd` at the version the tag resolves to on npm, and `ph init` installs the matching ph-cli.
2. For `no-docs`, it builds a second image that runs `base/strip-docs.sh`.
3. It copies `tasks/` into the run directory and points each task's `FROM ph-evals-base` at the image. It adds a last step to each Dockerfile that points `refs/ph-evals/start` at the starting commit, which `base/test.sh` diffs against. Each task without its own `tests/test.sh` gets `base/test.sh`. The `subgraph` and `processor` tasks get the reading-list model from `tasks/document-model/solution/files/` as `environment/files/`, as `SHARED_FILES` in `run.ts` lists.
4. It runs `harbor run` with `--trials` attempts per task (`-k`).
5. It reads each trial's result and trajectory, and searches the agent's logs for `dist/docs`, `npm pack` and `academy.vetra.io`.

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
  task.toml               timeouts, and [metadata] tier and pages
  environment/Dockerfile  FROM ph-evals-base, plus the task's starting state
  solution/solve.sh       the oracle
  solution/broken/*.sh    wrong solutions, which must score 0
  tests/test.sh           optional: the grader's entry point, base/test.sh by default
  tests/*.test.ts         hidden Vitest tests
```

- `base/test.sh` writes 1 or 0 to `/logs/verifier/reward.txt`. Before it grades, it writes the code-shape files: `changed-files.txt` (changed since `refs/ph-evals/start`), `codegen-owned.txt` and `legacy-files.txt`. It runs `pnpm run tsc` and `pnpm test` in `/app/project`, then copies `tests/*.test.ts` into `/app/project/eval-grader/` and runs them with the project's Vitest.
- `task.toml` sets no `environment_mode`, so the verifier runs in the agent's container and sees the project the agent left. Don't copy the `environment_mode = "separate"` that `harbor tasks init` writes.
- `[metadata] tier` is `core` or `advanced`. See [Tiers](#tiers). `pnpm verify` checks that every task sets it.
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

2. Write `instruction.md`, and set `tier` and `pages` in `task.toml`.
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

## Tiers

Each task is `core` or `advanced`, in `[metadata] tier`.

- **Core** tasks are basic actions every developer takes, such as creating a document model. With the docs, a core task should pass on every trial, so `passAll` false is a docs or product bug until shown otherwise. Without the docs, an agent often passes too, so compare the conditions by turns, cost, time and `legacyFiles`, not by reward.
- **Advanced** tasks have a wrong answer that compiles and runs, so the docs make the difference. Keep one only when its no-docs `passAt1` is 0.7 or lower.

The three tasks are core.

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
