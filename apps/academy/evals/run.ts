// Runs the Harbor tasks in evals/tasks against one ph-cli source and one docs
// condition. Run it from apps/academy with Node 24: `node evals/run.ts --help`.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import {
  isGraded,
  readTrials,
  suggestLabel,
  taskStats,
  type TaskStats,
} from "./summary.ts";
import {
  metadataField,
  metadataTier,
  TIERS,
  type Tier,
} from "./task-metadata.ts";

const HELP = `Usage: node evals/run.ts [options] [-- <extra harbor run args>]

  --source packed               Pack the checkout into a local registry (default).
  --source published[=<tag>]    Install ph-cmd and ph-cli from npm at a tag or
                                version (default tag: dev).
  --condition docs|no-docs      With the installed docs (default), or with every
                                copy of them and every pointer to them removed.
  --agent claude-code|oracle|broken
                                The agent (default: claude-code). oracle runs
                                each task's solution/solve.sh. broken runs each
                                of its solution/broken/*.sh as a task of its
                                own, and fails unless the hidden test rejects
                                every one.
  --model <id>                  The agent's model (default: claude-sonnet-5-5).
  --task <name>                 Run only this task. Repeatable.
  --tier core|advanced          Run only the tasks of this tier.
  --trials <k>                  Attempts per task (default: 3 for claude-code,
                                1 for oracle and broken).
  --record                      Append the run to evals/results.jsonl.
                                claude-code only.
  --concurrency <n>             Trials at a time (default: 3).
  --smoke                       Run the setup smoke tasks in base/smoke instead
                                of evals/tasks. oracle and broken only.

Environment: HARBOR_BIN (default: harbor on PATH), and for claude-code
CLAUDE_CODE_OAUTH_TOKEN from \`claude setup-token\`.`;

const EVALS = import.meta.dirname;
const REPO = path.resolve(EVALS, "../../..");
const PACKAGE_E2E = path.join(REPO, "test/package-e2e");
const REGISTRY_IN_DOCKER = "http://host.docker.internal:8080";
const LEDGER = path.join(EVALS, "results.jsonl");
// base/test.sh's reason when the hidden grader test fails.
const HIDDEN_TEST_FAILED = "the hidden grader test failed";

type Source = { kind: "packed" } | { kind: "published"; version: string };
type Condition = "docs" | "no-docs";

const { values } = parseArgs({
  options: {
    source: { type: "string", default: "packed" },
    condition: { type: "string", default: "docs" },
    agent: { type: "string", default: "claude-code" },
    model: { type: "string", default: "claude-sonnet-5-5" },
    task: { type: "string", multiple: true },
    tier: { type: "string" },
    trials: { type: "string" },
    record: { type: "boolean", default: false },
    concurrency: { type: "string", default: "3" },
    smoke: { type: "boolean", default: false },
    help: { type: "boolean", short: "h", default: false },
  },
  allowPositionals: true,
});
const extraHarborArgs = process.argv.includes("--")
  ? process.argv.slice(process.argv.indexOf("--") + 1)
  : [];

if (values.help) {
  console.log(HELP);
  process.exit(0);
}

let registry: ChildProcess | undefined;
function stopRegistry() {
  if (registry && registry.exitCode === null) registry.kill("SIGTERM");
}

function fail(message: string): never {
  console.error(`run.ts: ${message}`);
  stopRegistry();
  process.exit(1);
}

function parseSource(value: string): Source {
  if (value === "packed") return { kind: "packed" };
  if (value === "published") return { kind: "published", version: "dev" };
  if (value.startsWith("published=")) {
    const version = value.slice("published=".length);
    if (!/^[\w.+-]+$/.test(version)) fail(`not a tag or version: ${version}`);
    return { kind: "published", version };
  }
  fail(`--source must be packed or published[=<tag|version>], not ${value}`);
}

function parseCondition(value: string): Condition {
  if (value === "docs" || value === "no-docs") return value;
  fail(`--condition must be docs or no-docs, not ${value}`);
}

const source = parseSource(values.source);
const condition = parseCondition(values.condition);
const agent = values.agent;
if (agent !== "claude-code" && agent !== "oracle" && agent !== "broken") {
  fail(`--agent must be claude-code, oracle or broken, not ${agent}`);
}

// Smoke tasks prove the grader kit's setups; no agent runs them, so they
// have no tier.
if (values.smoke && agent === "claude-code") {
  fail("--smoke runs setup smoke tasks, so it needs --agent oracle or broken.");
}
if (values.smoke && values.tier !== undefined) {
  fail("--smoke tasks have no tier, so --tier doesn't apply.");
}
const TASKS = path.join(EVALS, values.smoke ? "base/smoke" : "tasks");
const tasksLabel = values.smoke ? "evals/base/smoke" : "evals/tasks";

const tier = values.tier as Tier | undefined;
if (tier !== undefined && !TIERS.includes(tier)) {
  fail(`--tier must be ${TIERS.join(" or ")}, not ${tier}`);
}
const trialsArg = values.trials ?? (agent === "claude-code" ? "3" : "1");
if (!/^[1-9]\d*$/.test(trialsArg)) {
  fail(`--trials must be a whole number of 1 or more, not ${trialsArg}`);
}
const trialsPerTask = Number(trialsArg);
if (values.record && agent !== "claude-code") {
  fail("--record records agent results, so it needs --agent claude-code.");
}

const harbor = process.env.HARBOR_BIN ?? "harbor";
if (spawnSync(harbor, ["--version"], { stdio: "ignore" }).status !== 0) {
  fail(
    `can't run ${harbor}. Install Harbor with \`uv tool install harbor==0.28.0\`, or set HARBOR_BIN.`,
  );
}
if (agent === "claude-code" && !process.env.CLAUDE_CODE_OAUTH_TOKEN) {
  fail("set CLAUDE_CODE_OAUTH_TOKEN (make one with `claude setup-token`).");
}

const allTasks = readdirSync(TASKS).filter((name) =>
  statSync(path.join(TASKS, name)).isDirectory(),
);
for (const task of values.task ?? []) {
  if (!allTasks.includes(task)) fail(`no task ${task} in ${tasksLabel}`);
}
const taskTier = (task: string) =>
  metadataTier(readFileSync(path.join(TASKS, task, "task.toml"), "utf8"));
for (const task of values.task ?? []) {
  if (tier !== undefined && taskTier(task) !== tier)
    fail(`--task ${task} isn't in --tier ${tier}`);
}
const release =
  source.kind === "published"
    ? await publishedVersion(source.version)
    : undefined;
const tasks = (values.task ?? allTasks).filter((task) => {
  if (tier !== undefined && taskTier(task) !== tier) return false;
  const required = metadataField(
    readFileSync(path.join(TASKS, task, "task.toml"), "utf8"),
    "requires_version",
  );
  if (!required || required === release) return true;
  const reason = task + " requires --source published=" + required;
  if (values.task) fail(reason);
  console.log("Skipping " + reason);
  return false;
});
if (tasks.length === 0) fail(`no task has tier ${tier}`);
const entries = datasetTasks();

function formatStats(task: string, stat: TaskStats): string {
  const pass =
    stat.passAt1 === null
      ? "not graded"
      : `pass@1 ${stat.passAt1.toFixed(2)}, pass^${stat.graded} ${stat.passAll ? "yes" : "no"}`;
  const medians = [
    stat.medianTurns === null ? null : `${stat.medianTurns} turns`,
    stat.medianCostUsd === null ? null : `${stat.medianCostUsd.toFixed(2)} USD`,
    stat.medianSeconds === null ? null : `${Math.round(stat.medianSeconds)} s`,
  ].filter(Boolean);
  return `  ${task}: ${stat.passed}/${stat.graded} passed, ${pass}${medians.length > 0 ? `; median ${medians.join(", ")}` : ""}`;
}

// Async, so the registry's stdout pipe keeps draining while the command runs.
function exec(
  command: string,
  args: string[],
  options: { input?: string; env?: NodeJS.ProcessEnv } = {},
): Promise<number | string> {
  console.log(`$ ${command} ${args.join(" ")}`);
  const child = spawn(command, args, {
    stdio: [
      options.input === undefined ? "inherit" : "pipe",
      "inherit",
      "inherit",
    ],
    env: options.env,
  });
  child.stdin?.end(options.input);
  return new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code, signal) => resolve(code ?? signal ?? "unknown"));
  });
}

async function run(
  command: string,
  args: string[],
  options: { input?: string } = {},
) {
  const status = await exec(command, args, options);
  if (status !== 0) fail(`${command} exited with ${status}`);
}

// Starts serve-registry.ts and resolves with its digest once it prints READY.
function startRegistry(): Promise<{ child: ChildProcess; digest: string }> {
  const tsx = path.join(PACKAGE_E2E, "node_modules/.bin/tsx");
  if (!existsSync(tsx))
    fail(`${tsx} is missing. Run \`pnpm install\` at the repo root.`);
  console.log(
    "Starting the local registry and publishing the workspace (a few minutes).",
  );
  const child = spawn(tsx, ["scripts/serve-registry.ts"], {
    cwd: PACKAGE_E2E,
    stdio: ["ignore", "pipe", "inherit"],
  });
  return new Promise((resolve, reject) => {
    let buffer = "";
    child.stdout!.on("data", (chunk: Buffer) => {
      process.stdout.write(chunk);
      buffer += chunk.toString();
      const match = /^READY (\w+)$/m.exec(buffer);
      if (match) resolve({ child, digest: match[1]! });
    });
    child.on("exit", (code) =>
      reject(new Error(`serve-registry.ts exited with ${code}`)),
    );
  });
}

async function publishedVersion(version: string): Promise<string> {
  const res = await fetch("https://registry.npmjs.org/ph-cmd");
  if (!res.ok) fail(`can't read ph-cmd from npm: HTTP ${res.status}`);
  const manifest = (await res.json()) as {
    "dist-tags": Record<string, string>;
    versions: Record<string, unknown>;
  };
  const resolved = manifest["dist-tags"][version] ?? version;
  if (!(resolved in manifest.versions))
    fail(`ph-cmd has no tag or version ${version}`);
  return resolved;
}

async function buildBase(tag: string, buildArgs: Record<string, string>) {
  const args = ["build", "-t", tag];
  for (const [key, value] of Object.entries(buildArgs))
    args.push("--build-arg", `${key}=${value}`);
  if (process.platform === "linux")
    args.push("--add-host=host.docker.internal:host-gateway");
  await run("docker", [...args, path.join(EVALS, "base")]);
}

// A starting state: `FROM ph-evals-<state>` starts a task's Dockerfile, and
// each states/<state>/Dockerfile starts from another state. `project` is the
// project as `ph init` leaves it, in the run's source and condition.
const STATE_FROM = /^FROM ph-evals-([\w-]+)$/m;
const PROJECT_STATE = "project";

function stateOf(dockerfile: string, label: string): string {
  const state = STATE_FROM.exec(readFileSync(dockerfile, "utf8"))?.[1];
  if (!state) fail(`${label}: the Dockerfile must start FROM ph-evals-<state>`);
  // ph-evals-base is the base image; states/project would never be built.
  if (state === "base" || existsSync(path.join(EVALS, "states", PROJECT_STATE)))
    fail(`${label}: "base" and "project" are reserved state names`);
  if (
    state !== PROJECT_STATE &&
    !existsSync(path.join(EVALS, "states", state, "Dockerfile"))
  )
    fail(`${label}: no starting state ${state} in evals/states`);
  return state;
}

/** The state and the states it starts from, checked, without building them. */
function stateChain(state: string, seen: string[] = []): string[] {
  if (seen.includes(state))
    fail(`a cycle in evals/states: ${[...seen, state].join(" -> ")}`);
  if (state === PROJECT_STATE) return [...seen, state];
  const parent = stateOf(
    path.join(EVALS, "states", state, "Dockerfile"),
    `states/${state}`,
  );
  return stateChain(parent, [...seen, state]);
}

/** Builds the state and the states it starts from, and returns its image. */
async function buildState(
  state: string,
  projectImage: string,
  built: Map<string, string>,
): Promise<string> {
  const known = built.get(state);
  if (known) return known;
  const tag = `ph-evals-${state}:${projectImage.split(":")[1]}`;
  if (state === PROJECT_STATE) {
    await run("docker", ["tag", projectImage, tag]);
  } else {
    const source = path.join(EVALS, "states", state);
    const parent = await buildState(
      stateOf(path.join(source, "Dockerfile"), `states/${state}`),
      projectImage,
      built,
    );
    const context = path.join(runDir, "states", state);
    cpSync(source, context, { recursive: true });
    const dockerfile = path.join(context, "Dockerfile");
    writeFileSync(
      dockerfile,
      readFileSync(dockerfile, "utf8").replace(STATE_FROM, `FROM ${parent}`),
    );
    await run("docker", ["build", "-t", tag, context]);
  }
  built.set(state, tag);
  return tag;
}

// A task's wrong solutions: the names of its solution/broken/*.sh.
function brokenVariants(task: string): string[] {
  const dir = path.join(TASKS, task, "solution/broken");
  const variants = existsSync(dir)
    ? readdirSync(dir)
        .filter((file) => file.endsWith(".sh"))
        .map((file) => file.slice(0, -".sh".length))
    : [];
  if (variants.length === 0)
    fail(`${task}: --agent broken needs at least one solution/broken/*.sh`);
  return variants;
}

// The dataset's tasks: each task, or with --agent broken, one task per wrong
// solution, whose solve.sh is the variant and whose oracle.sh is the oracle.
function datasetTasks(): { name: string; task: string; variant?: string }[] {
  if (agent !== "broken") return tasks.map((task) => ({ name: task, task }));
  return tasks.flatMap((task) =>
    brokenVariants(task).map((variant) => ({
      name: `${task}-broken-${variant}`,
      task,
      variant,
    })),
  );
}

// A copy of the tasks whose Dockerfiles start FROM their state's image, with
// the grader kit in tests/grader-kit/ and in solution/grader-kit/, for an
// oracle that calls reactor-mcp, and base/test.sh for a task without its own
// tests/test.sh.
function writeDataset(dir: string, stateImages: Map<string, string>) {
  for (const { name, task, variant } of entries) {
    const target = path.join(dir, name);
    cpSync(path.join(TASKS, task), target, { recursive: true });
    if (variant) {
      const solution = path.join(target, "solution");
      cpSync(path.join(solution, "solve.sh"), path.join(solution, "oracle.sh"));
      cpSync(
        path.join(solution, "broken", `${variant}.sh`),
        path.join(solution, "solve.sh"),
      );
    }
    for (const into of ["tests", "solution"])
      cpSync(
        path.join(EVALS, "base/grader-kit"),
        path.join(target, into, "grader-kit"),
        { recursive: true },
      );
    const testSh = path.join(target, "tests/test.sh");
    if (!existsSync(testSh)) cpSync(path.join(EVALS, "base/test.sh"), testSh);
    const dockerfile = path.join(target, "environment/Dockerfile");
    const text = readFileSync(dockerfile, "utf8");
    const image = stateImages.get(stateOf(dockerfile, task))!;
    // base/test.sh diffs the project against this ref for the code-shape
    // signals. A ref outside refs/tags doesn't show in `git tag`.
    writeFileSync(
      dockerfile,
      `${text.replace(STATE_FROM, `FROM ${image}`).trimEnd()}\nRUN git -C /app/project update-ref refs/ph-evals/start HEAD || true\n`,
    );
  }
}

const sourceLabel =
  source.kind === "packed" ? "packed" : `published-${source.version}`;
const runId = `${new Date().toISOString().replace(/[:.]/g, "-")}_${sourceLabel}_${condition}_${agent}`;
const runDir = path.join(EVALS, ".runs", runId);
// Checked, with the states they start from, before any image builds.
const taskStates = new Set(
  tasks.map((task) =>
    stateOf(path.join(TASKS, task, "environment/Dockerfile"), task),
  ),
);
for (const state of taskStates) stateChain(state);
mkdirSync(runDir, { recursive: true });

process.on("SIGINT", () => {
  stopRegistry();
  process.exit(130);
});
process.on("SIGTERM", () => {
  stopRegistry();
  process.exit(143);
});

// The docs the run used: the checkout for packed, the release tag for published.
function docsCommit(phCliVersion: string): string | null {
  const ref = source.kind === "packed" ? "HEAD" : `v${phCliVersion}^{commit}`;
  const git = spawnSync(
    "git",
    ["-C", REPO, "rev-parse", "-q", "--verify", ref],
    {
      encoding: "utf8",
    },
  );
  return git.status === 0 ? git.stdout.trim() : null;
}

try {
  let baseImage: string;
  let phCliVersion: string;
  if (source.kind === "packed") {
    if (!existsSync(path.join(REPO, "clis/ph-cli/dist/docs/README.md"))) {
      fail(
        "clis/ph-cli/dist/docs/README.md is missing. Run `pnpm install` and `pnpm build` at the repo root first.",
      );
    }
    phCliVersion = JSON.parse(
      readFileSync(path.join(REPO, "clis/ph-cli/package.json"), "utf8"),
    ).version;
    const started = await startRegistry();
    registry = started.child;
    baseImage = "ph-evals-base:packed";
    await buildBase(baseImage, {
      REGISTRY_URL: REGISTRY_IN_DOCKER,
      PH_VERSION: "dev",
      CACHEBUST: started.digest,
    });
  } else {
    phCliVersion = release!;
    baseImage = `ph-evals-base:published-${phCliVersion}`;
    await buildBase(baseImage, {
      PH_VERSION: phCliVersion,
      CACHEBUST: phCliVersion,
    });
  }

  let image = baseImage;
  if (condition === "no-docs") {
    image = `${baseImage}-no-docs`;
    await run("docker", ["build", "-t", image, "-"], {
      input: `FROM ${baseImage}\nRUN /opt/ph-evals/strip-docs.sh\n`,
    });
  }

  const stateImages = new Map<string, string>();
  for (const state of taskStates) await buildState(state, image, stateImages);
  const dataset = path.join(runDir, "dataset");
  writeDataset(dataset, stateImages);

  const harborArgs = [
    "run",
    "-p",
    dataset,
    "-a",
    agent === "broken" ? "oracle" : agent,
    "-k",
    String(trialsPerTask),
    "-n",
    values.concurrency,
    // A short job path keeps the trial logs under Windows' 260-character
    // limit, past which Harbor fails to convert the agent's trajectory.
    "-o",
    runDir,
    "--job-name",
    "job",
    "-y",
  ];
  if (agent === "claude-code") harborArgs.push("-m", values.model);
  if (process.platform === "linux" && source.kind === "packed") {
    // The trial containers install from the host's registry too.
    const overlay = path.join(runDir, "compose-host-gateway.yaml");
    writeFileSync(
      overlay,
      'services:\n  main:\n    extra_hosts:\n      - "host.docker.internal:host-gateway"\n',
    );
    harborArgs.push("--extra-docker-compose", overlay);
  }
  harborArgs.push(...extraHarborArgs);

  const harborStatus = await exec(harbor, harborArgs, {
    env:
      agent === "claude-code"
        ? { ...process.env, CLAUDE_FORCE_OAUTH: "true" }
        : process.env,
  });

  const jobDir = path.join(runDir, "job");
  const trials = readTrials(jobDir);
  const stats = taskStats(trials);
  const jobResult = path.join(jobDir, "result.json");
  // What results.jsonl records of the run; summary.json adds local details.
  const runInfo = {
    runId,
    jobId: existsSync(jobResult)
      ? JSON.parse(readFileSync(jobResult, "utf8")).id
      : null,
    source: sourceLabel,
    phCliVersion,
    docsCommit: docsCommit(phCliVersion),
    condition,
    agent,
    model: agent === "claude-code" ? values.model : null,
    tier: tier ?? null,
    k: trialsPerTask,
    tasks: stats,
  };
  const summary = {
    ...runInfo,
    image,
    jobDir,
    harborExitCode: harborStatus,
    trials,
  };
  writeFileSync(
    path.join(runDir, "summary.json"),
    `${JSON.stringify(summary, null, 2)}\n`,
  );

  console.log(`\nRun ${runId}, Harbor job ${summary.jobId}`);
  for (const trial of trials) {
    const reached =
      trial.docsReached.length > 0
        ? ` docs reached via: ${trial.docsReached.join(", ")}`
        : "";
    console.log(
      `  ${trial.trial}: reward ${trial.reward ?? "none"}${trial.docsLeft ? " (excluded: docs left in the container)" : ""}${trial.error ? ` (${trial.error})` : ""}${trial.costUsd === null ? "" : `, ${trial.costUsd.toFixed(2)} USD`}${trial.turns === null ? "" : `, ${trial.turns} turns`}${reached}`,
    );
  }
  for (const [task, stat] of Object.entries(stats))
    console.log(formatStats(task, stat));
  if (values.record && (harborStatus !== 0 || trials.length === 0)) {
    console.error(
      `Not recorded: Harbor exited with ${harborStatus} after ${trials.length} trials.`,
    );
  } else if (values.record) {
    const entry = {
      recordedAt: new Date().toISOString(),
      ...runInfo,
      trials: trials.map((trial) => ({
        ...trial,
        label:
          isGraded(trial) && trial.reward === 1
            ? undefined
            : suggestLabel(trial, condition),
      })),
    };
    appendFileSync(LEDGER, `${JSON.stringify(entry)}\n`);
    console.log(`Recorded in ${LEDGER}`);
  }
  console.log(`Summary: ${path.join(runDir, "summary.json")}`);
  if (harborStatus !== 0) {
    process.exitCode = typeof harborStatus === "number" ? harborStatus : 1;
  } else if (trials.length === 0 || trials.some((t) => !isGraded(t))) {
    console.error("A trial has no valid reward. See its verifier log.");
    process.exitCode = 1;
  } else if (agent === "oracle" && trials.some((t) => t.reward !== 1)) {
    console.error("A reference solution did not pass its grader.");
    process.exitCode = 1;
  } else if (agent === "broken") {
    // A wrong solution shows the grader works only when the hidden test fails.
    const uncaught = trials.filter((t) => t.reason !== HIDDEN_TEST_FAILED);
    for (const trial of uncaught)
      console.error(
        `${trial.task}: the hidden test didn't reject it (reward ${trial.reward}: ${trial.reason})`,
      );
    if (uncaught.length > 0) process.exitCode = 1;
  }
} finally {
  stopRegistry();
}
