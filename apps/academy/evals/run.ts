// Runs the Harbor tasks in evals/tasks against one ph-cli source and one docs
// condition. Run it from apps/academy with Node 24: `node evals/run.ts --help`.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import {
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
  --concurrency <n>             Trials at a time (default: 3).

Environment: HARBOR_BIN (default: harbor on PATH), and for claude-code
CLAUDE_CODE_OAUTH_TOKEN from \`claude setup-token\`.`;

const EVALS = import.meta.dirname;
const REPO = path.resolve(EVALS, "../../..");
const PACKAGE_E2E = path.join(REPO, "test/package-e2e");
const REGISTRY_IN_DOCKER = "http://host.docker.internal:8080";
const ACADEMY_HOST = "academy.vetra.io";
const LEAK_PATTERNS = ["dist/docs", "npm pack", ACADEMY_HOST];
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
    concurrency: { type: "string", default: "3" },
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

const harbor = process.env.HARBOR_BIN ?? "harbor";
if (spawnSync(harbor, ["--version"], { stdio: "ignore" }).status !== 0) {
  fail(
    `can't run ${harbor}. Install Harbor with \`uv tool install harbor==0.28.0\`, or set HARBOR_BIN.`,
  );
}
if (agent === "claude-code" && !process.env.CLAUDE_CODE_OAUTH_TOKEN) {
  fail("set CLAUDE_CODE_OAUTH_TOKEN (make one with `claude setup-token`).");
}

const allTasks = readdirSync(path.join(EVALS, "tasks")).filter((name) =>
  statSync(path.join(EVALS, "tasks", name)).isDirectory(),
);
const tasks = values.task ?? allTasks;
for (const task of tasks) {
  if (!allTasks.includes(task)) fail(`no task ${task} in evals/tasks`);
}
const entries = datasetTasks();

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

// Files a task takes from elsewhere in evals/, copied into its directory in
// the dataset: task -> [path in evals/, path in the task]. The subgraph and
// processor tasks start from the reading-list model of the document-model
// oracle.
const SHARED_FILES: Record<string, [string, string][]> = {
  subgraph: [["tasks/document-model/solution/files", "environment/files"]],
  processor: [["tasks/document-model/solution/files", "environment/files"]],
};

// A task's wrong solutions: the names of its solution/broken/*.sh.
function brokenVariants(task: string): string[] {
  const dir = path.join(EVALS, "tasks", task, "solution/broken");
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

// A copy of the tasks whose Dockerfiles start FROM the given image, with the
// shared files, and base/test.sh for a task without its own tests/test.sh.
function writeDataset(dir: string, image: string) {
  for (const { name, task, variant } of entries) {
    const target = path.join(dir, name);
    cpSync(path.join(EVALS, "tasks", task), target, { recursive: true });
    if (variant) {
      const solution = path.join(target, "solution");
      cpSync(path.join(solution, "solve.sh"), path.join(solution, "oracle.sh"));
      cpSync(
        path.join(solution, "broken", `${variant}.sh`),
        path.join(solution, "solve.sh"),
      );
    }
    for (const [from, to] of SHARED_FILES[task] ?? [])
      cpSync(path.join(EVALS, from), path.join(target, to), {
        recursive: true,
      });
    const testSh = path.join(target, "tests/test.sh");
    if (!existsSync(testSh)) cpSync(path.join(EVALS, "base/test.sh"), testSh);
    const dockerfile = path.join(target, "environment/Dockerfile");
    const text = readFileSync(dockerfile, "utf8");
    if (!/^FROM ph-evals-base$/m.test(text))
      fail(`${task}: environment/Dockerfile must start FROM ph-evals-base`);
    writeFileSync(
      dockerfile,
      text.replace(/^FROM ph-evals-base$/m, `FROM ${image}`),
    );
  }
}

function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));
}

type TrialSummary = {
  trial: string;
  task: string;
  reward: number | null;
  reason: string | null;
  // The no-docs container still held docs, so the trial measured nothing.
  docsLeft: boolean;
  error: string | null;
  costUsd: number | null;
  outputTokens: number | null;
  turns: number | null;
  docsReached: string[];
};

// Reads each trial's result and searches the agent's logs for signs that it
// reached the docs anyway: the docs path, npm pack, or the Academy site.
function summarize(jobDir: string): TrialSummary[] {
  return readdirSync(jobDir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        existsSync(path.join(jobDir, entry.name, "result.json")),
    )
    .map((entry) => {
      const trialDir = path.join(jobDir, entry.name);
      const result = JSON.parse(
        readFileSync(path.join(trialDir, "result.json"), "utf8"),
      );
      const rewards = result.verifier_result?.rewards ?? {};
      const reward = typeof rewards.reward === "number" ? rewards.reward : null;
      const stdout = path.join(trialDir, "verifier/test-stdout.txt");
      const reason = existsSync(stdout)
        ? ([
            ...readFileSync(stdout, "utf8").matchAll(/^reward \d+: (.*)$/gm),
          ].at(-1)?.[1] ?? null)
        : null;
      const docsReached = new Set<string>();
      let turns: number | null = null;
      for (const file of filesUnder(path.join(trialDir, "agent"))) {
        const text = readFileSync(file, "utf8");
        for (const pattern of LEAK_PATTERNS)
          if (text.includes(pattern)) docsReached.add(pattern);
        // Claude Code's final stream-json message carries the turn count.
        for (const match of text.matchAll(/"num_turns":\s*(\d+)/g))
          turns = Number(match[1]);
      }
      return {
        trial: entry.name,
        task: result.task_name ?? entry.name.replace(/__.*$/, ""),
        reward,
        reason,
        docsLeft: reason?.startsWith("no-docs condition, but") ?? false,
        error: result.exception_info?.exception_type ?? null,
        costUsd: result.agent_result?.cost_usd ?? null,
        outputTokens: result.agent_result?.n_output_tokens ?? null,
        turns,
        docsReached: [...docsReached],
      };
    });
}

const sourceLabel =
  source.kind === "packed" ? "packed" : `published-${source.version}`;
const runId = `${new Date().toISOString().replace(/[:.]/g, "-")}_${sourceLabel}_${condition}_${agent}`;
const runDir = path.join(EVALS, ".runs", runId);
mkdirSync(runDir, { recursive: true });

process.on("SIGINT", () => {
  stopRegistry();
  process.exit(130);
});
process.on("SIGTERM", () => {
  stopRegistry();
  process.exit(143);
});

try {
  let baseImage: string;
  if (source.kind === "packed") {
    if (!existsSync(path.join(REPO, "clis/ph-cli/dist/docs/README.md"))) {
      fail(
        "clis/ph-cli/dist/docs/README.md is missing. Run `pnpm install` and `pnpm build` at the repo root first.",
      );
    }
    const started = await startRegistry();
    registry = started.child;
    baseImage = "ph-evals-base:packed";
    await buildBase(baseImage, {
      REGISTRY_URL: REGISTRY_IN_DOCKER,
      PH_VERSION: "dev",
      CACHEBUST: started.digest,
    });
  } else {
    const version = await publishedVersion(source.version);
    baseImage = `ph-evals-base:published-${version}`;
    await buildBase(baseImage, { PH_VERSION: version, CACHEBUST: version });
  }

  let image = baseImage;
  if (condition === "no-docs") {
    image = `${baseImage}-no-docs`;
    await run("docker", ["build", "-t", image, "-"], {
      input: `FROM ${baseImage}\nRUN /opt/ph-evals/strip-docs.sh\n`,
    });
  }

  const dataset = path.join(runDir, "dataset");
  writeDataset(dataset, image);

  const harborArgs = [
    "run",
    "-p",
    dataset,
    "-a",
    agent === "broken" ? "oracle" : agent,
    "-k",
    "1",
    "-n",
    values.concurrency,
    "-o",
    path.join(runDir, "jobs"),
    "--job-name",
    runId,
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

  const jobDir = path.join(runDir, "jobs", runId);
  const trials = existsSync(jobDir) ? summarize(jobDir) : [];
  const jobResult = path.join(jobDir, "result.json");
  const summary = {
    runId,
    jobId: existsSync(jobResult)
      ? JSON.parse(readFileSync(jobResult, "utf8")).id
      : null,
    source: sourceLabel,
    condition,
    agent,
    model: agent === "claude-code" ? values.model : null,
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
      `  ${trial.task}: reward ${trial.reward ?? "none"}${trial.docsLeft ? " (excluded: docs left in the container)" : ""}${trial.error ? ` (${trial.error})` : ""}${trial.costUsd === null ? "" : `, ${trial.costUsd.toFixed(2)} USD`}${trial.turns === null ? "" : `, ${trial.turns} turns`}${reached}`,
    );
  }
  console.log(`Summary: ${path.join(runDir, "summary.json")}`);
  if (harborStatus !== 0) {
    process.exitCode = typeof harborStatus === "number" ? harborStatus : 1;
  } else if (trials.length === 0 || trials.some((t) => t.reward === null)) {
    console.error("A trial has no reward, so the run graded nothing for it.");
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
