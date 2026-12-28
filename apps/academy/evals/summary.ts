// Reads a Harbor job directory into the trials and per-task aggregates that
// run.ts writes to summary.json and evals/results.jsonl.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  matchesWrite,
  trajectoryEvents,
} from "./base/grader-kit/tool-evidence.ts";
import { metadataPages } from "./task-metadata.ts";

// Text in an agent's logs that shows it reached the docs: the installed pages,
// a packed ph-cli, or the Academy site.
const LEAK_PATTERNS = ["dist/docs", "npm pack", "academy.vetra.io"];
const EDIT_TOOLS = new Set(["Edit", "MultiEdit", "Write", "NotebookEdit"]);
const PROJECT = "/app/project/";
// Files with codegen's banner that also take entries by hand, as the docs say
// to do for processors/connect.ts: codegen's seedModuleAggregateFile keeps
// their content. An edit to one of these isn't a codegen violation.
const MODULE_AGGREGATES = new Set([
  "document-models/document-models.ts",
  "document-models/index.ts",
  "document-models/upgrade-manifests.ts",
  "editors/editors.ts",
  "editors/index.ts",
  "processors/connect.ts",
  "processors/switchboard.ts",
  "subgraphs/index.ts",
]);

export type Shape = {
  /** A Bash command ran `ph generate` or `ph-cli generate`. Null without a trajectory. */
  ranPhGenerate: boolean | null;
  /** Files only codegen writes that the agent edited with Edit or Write. */
  codegenFilesEdited: string[] | null;
  /** Changed files in a form 6.4 removes: a `<name>.json` spec, `gen/`, `BaseSubgraph`. */
  legacyFiles: string[] | null;
};

export type Trial = {
  trial: string;
  task: string;
  reward: number | null;
  /** False when Harbor says the reward doesn't measure the agent, such as after an API or usage-limit error. */
  rewardValid: boolean;
  reason: string | null;
  // The no-docs container still held docs, so the trial measured nothing.
  docsLeft: boolean;
  error: string | null;
  costUsd: number | null;
  outputTokens: number | null;
  turns: number | null;
  /** The agent's run time, without setup and grading. */
  seconds: number | null;
  docsReached: string[];
  /** Null without a trajectory, as for the oracle. */
  pages: {
    /** Every docs page the agent read with Read or named in a Bash command. */
    opened: string[];
    /** The task's `[metadata] pages` that the agent opened. */
    listedOpened: string[];
    /** The task's `[metadata] pages` that the agent didn't open. */
    listedNotOpened: string[];
  } | null;
  shape: Shape;
};

export type TaskStats = {
  trials: number;
  /** Trials with a valid reward that measured something: not docsLeft. */
  graded: number;
  passed: number;
  /** The share of graded trials that passed. */
  passAt1: number | null;
  /** Every graded trial passed. */
  passAll: boolean | null;
  /** Medians over the graded trials. */
  medianTurns: number | null;
  medianCostUsd: number | null;
  medianSeconds: number | null;
};

// Expand globs against the recorded bundle for subscription runs.
// Harbor only has the checkout's docs-next tree.
const DOCS_NEXT = path.join(import.meta.dirname, "../docs-next");
const docsFiles = new Map<string, string[]>();
function listDocsFiles(root: string) {
  let files = docsFiles.get(root);
  if (!files) {
    files = readdirSync(root, { recursive: true })
      .map((file) => String(file).split(path.sep).join("/"))
      .filter((file) => file.endsWith(".md") && !/(^|\/)_/.test(file));
    docsFiles.set(root, files);
  }
  return files;
}

const globPattern = (glob: string) =>
  new RegExp(
    `^${glob
      .replace(/[.+^${}()|\\]/g, "\\$&")
      .replace(/\*/g, "[^/]*")
      .replace(/\?/g, "[^/]")}$`,
  );

/** The page ID of a path under dist/docs: `02-document-models/04-add-operations.md` gives `document-models/add-operations`. */
const pageId = (file: string) =>
  file
    .replace(/\.md$/, "")
    .split("/")
    .map((name) => name.replace(/^\d+-/, ""))
    .join("/");

/**
 * The docs pages that Read paths or Bash commands open, in order. A `cd` into
 * dist/docs carries over to later words and commands, as the agent's shell
 * keeps its directory, and a glob expands to the docs-next pages it matches.
 * Recognize literal docs path assignments, never evaluate shell expressions.
 */
export function docsPageIds(...texts: string[]): string[] {
  return docsPageIdsFrom(DOCS_NEXT, ...texts);
}

export function docsPageIdsFrom(root: string, ...texts: string[]): string[] {
  const ids: string[] = [];
  // The directory under dist/docs, or null outside it.
  let cwd: string | null = null;
  const directories = new Map<string, string>();
  const expand = (token: string) => {
    const word = token.replace(/^['"]|['"]$/g, "");
    if (token.startsWith("'")) return word;
    return word.replace(
      /^\$(?:\{(\w+)\}|(\w+))(?=\/|$)/,
      (match, braced, plain) => directories.get(braced ?? plain) ?? match,
    );
  };
  const underDocs = (word: string): string | null => {
    const at = word.indexOf("dist/docs");
    if (at >= 0) return word.slice(at + "dist/docs".length).replace(/^\/+/, "");
    if (cwd === null || word.startsWith("/") || word.startsWith("-"))
      return null;
    return path.posix.join(cwd, word);
  };
  for (const text of texts) {
    for (const segment of text.split(/&&|\|\||[;\n|]/)) {
      const assignment = /^(?:export\s+)?(\w+)=(\S*)$/.exec(segment.trim());
      if (assignment) {
        const value = expand(assignment[2]!);
        if (/(^|\/)dist\/docs(\/|$)/.test(value))
          directories.set(assignment[1]!, value);
        else directories.delete(assignment[1]!);
        continue;
      }
      const words = segment.trim().split(/\s+/).map(expand);
      if (words[0] === "cd") {
        const target = words[1] ?? "";
        const inside = underDocs(target);
        const normal =
          inside === null ? null : path.posix.normalize(inside || ".");
        // `cd ..` from the docs root leaves the docs.
        cwd =
          normal === null || normal.startsWith("..")
            ? null
            : normal === "."
              ? ""
              : normal;
        continue;
      }
      if (words[0] === "ls" || words[0] === "find") continue;
      for (const word of words) {
        const file = underDocs(word);
        if (file === null || !file.endsWith(".md")) continue;
        const pages = /[*?]/.test(file)
          ? listDocsFiles(root).filter((page) => globPattern(file).test(page))
          : [file];
        ids.push(...pages.map(pageId));
      }
    }
  }
  return ids;
}

const projectPath = (file: string) =>
  file.startsWith(PROJECT) ? file.slice(PROJECT.length) : file;

const readJson = (file: string): any =>
  existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined;

/** Harbor writes the trajectory after the run, and may write a partial one. */
function readTrajectory(file: string): any {
  try {
    return readJson(file);
  } catch {
    return undefined;
  }
}

/**
 * A command that runs `ph generate` or `ph-cli generate`, not one that only
 * mentions it or asks for its help.
 */
export const runsPhGenerate = (command: string) =>
  command
    .split(/[;&|\n]+/)
    .some(
      (segment) =>
        /^\s*\(?\s*(?:(?:pnpm|npx)\s+(?:exec\s+)?)?ph(?:-cli)?\s+generate\b/.test(
          segment,
        ) && !/\s(?:--help|-h)\b/.test(segment),
    );

const readLines = (file: string): string[] | null =>
  existsSync(file)
    ? readFileSync(file, "utf8").split("\n").filter(Boolean)
    : null;

function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));
}

/** The tool calls of an ATIF trajectory, which Harbor writes for Claude Code. */
function toolCalls(
  trajectory: any,
): { name: string; arguments: Record<string, unknown> }[] {
  return (trajectory?.steps ?? []).flatMap((step: any) =>
    (step.tool_calls ?? []).map((call: any) => ({
      name: call.function_name,
      arguments: call.arguments ?? {},
    })),
  );
}

function seconds(span: { started_at?: string; finished_at?: string } | null) {
  if (!span?.started_at || !span.finished_at) return null;
  return (Date.parse(span.finished_at) - Date.parse(span.started_at)) / 1000;
}

export function readTrial(trialDir: string): Trial {
  const result = readJson(path.join(trialDir, "result.json"));
  const rewards = result.verifier_result?.rewards ?? {};
  const verifier = path.join(trialDir, "verifier");
  const stdout = path.join(verifier, "test-stdout.txt");
  let reason = existsSync(stdout)
    ? ([...readFileSync(stdout, "utf8").matchAll(/^reward \d+: (.*)$/gm)].at(
        -1,
      )?.[1] ?? null)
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

  const trajectory = readTrajectory(
    path.join(trialDir, "agent/trajectory.json"),
  );
  let reward = typeof rewards.reward === "number" ? rewards.reward : null;
  const pending = path.join(verifier, "pending-tool.json");
  if (reward === 1 && existsSync(pending)) {
    if (!trajectory) {
      reason = "invalid grader: required tool trajectory missing";
      reward = null;
    } else if (!matchesWrite(trajectoryEvents(trajectory), readJson(pending))) {
      reason = "no matching reactor-mcp write";
      reward = 0;
    }
  }
  const calls = toolCalls(trajectory);
  const commands = calls
    .filter((call) => call.name === "Bash")
    .map((call) => String(call.arguments.command ?? ""));
  const opened = new Set([
    ...calls
      .filter((call) => call.name === "Read")
      .flatMap((call) => docsPageIds(String(call.arguments.file_path ?? ""))),
    ...docsPageIds(...commands),
  ]);
  const edited = new Set(
    calls
      .filter((call) => EDIT_TOOLS.has(call.name))
      .map((call) =>
        projectPath(
          String(call.arguments.file_path ?? call.arguments.notebook_path),
        ),
      ),
  );
  const owned = readLines(path.join(verifier, "codegen-owned.txt"));
  const taskToml = path.join(result.config?.task?.path ?? "", "task.toml");
  const pages = existsSync(taskToml)
    ? (metadataPages(readFileSync(taskToml, "utf8")) ?? [])
    : [];

  return {
    trial: path.basename(trialDir),
    task: result.task_name ?? path.basename(trialDir).replace(/__.*$/, ""),
    reward,
    rewardValid:
      result.reward_valid !== false && !reason?.startsWith("invalid grader:"),
    reason,
    docsLeft: reason?.startsWith("no-docs condition, but") ?? false,
    error: result.exception_info?.exception_type ?? null,
    costUsd: result.agent_result?.cost_usd ?? null,
    outputTokens: result.agent_result?.n_output_tokens ?? null,
    turns,
    seconds: seconds(result.agent_execution),
    docsReached: [...docsReached],
    pages: trajectory
      ? {
          opened: [...opened].sort(),
          listedOpened: pages.filter((page) => opened.has(page)),
          listedNotOpened: pages.filter((page) => !opened.has(page)),
        }
      : null,
    shape: {
      ranPhGenerate: trajectory ? commands.some(runsPhGenerate) : null,
      codegenFilesEdited:
        trajectory && owned
          ? owned.filter(
              (file) => edited.has(file) && !MODULE_AGGREGATES.has(file),
            )
          : null,
      legacyFiles: readLines(path.join(verifier, "legacy-files.txt")),
    },
  };
}

/** The trials of a Harbor job directory: each subdirectory with a result.json. */
export function readTrials(jobDir: string): Trial[] {
  if (!existsSync(jobDir)) return [];
  return readdirSync(jobDir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        existsSync(path.join(jobDir, entry.name, "result.json")),
    )
    .map((entry) => readTrial(path.join(jobDir, entry.name)))
    .sort(
      (a, b) => a.task.localeCompare(b.task) || a.trial.localeCompare(b.trial),
    );
}

function median(values: (number | null)[]): number | null {
  const known = values
    .filter((value): value is number => value !== null)
    .sort((a, b) => a - b);
  if (known.length === 0) return null;
  const middle = Math.floor(known.length / 2);
  return known.length % 2 === 1
    ? known[middle]!
    : (known[middle - 1]! + known[middle]!) / 2;
}

export const isGraded = (trial: Trial) =>
  trial.reward !== null && trial.rewardValid && !trial.docsLeft;

export function taskStats(trials: Trial[]): Record<string, TaskStats> {
  const byTask = new Map<string, Trial[]>();
  for (const trial of trials)
    byTask.set(trial.task, [...(byTask.get(trial.task) ?? []), trial]);
  return Object.fromEntries(
    [...byTask].map(([task, group]) => {
      const graded = group.filter(isGraded);
      const passed = graded.filter((trial) => trial.reward === 1).length;
      return [
        task,
        {
          trials: group.length,
          graded: graded.length,
          passed,
          passAt1: graded.length === 0 ? null : passed / graded.length,
          passAll: graded.length === 0 ? null : passed === graded.length,
          medianTurns: median(graded.map((trial) => trial.turns)),
          medianCostUsd: median(graded.map((trial) => trial.costUsd)),
          medianSeconds: median(graded.map((trial) => trial.seconds)),
        },
      ];
    }),
  );
}

export const LABELS = [
  "docs missing",
  "docs wrong",
  "page not found",
  "agent",
  "grader",
  "env",
] as const;
export type Label = (typeof LABELS)[number];

/**
 * A first label for a failed trial: env when the trial measured nothing, page
 * not found when the agent had the docs but opened none of the task's pages.
 * Null leaves the call to a person.
 */
export function suggestLabel(
  trial: Trial,
  condition: "docs" | "no-docs",
): Label | null {
  if (!isGraded(trial)) return "env";
  if (
    condition === "docs" &&
    trial.pages !== null &&
    trial.pages.listedOpened.length === 0 &&
    trial.pages.listedNotOpened.length > 0
  )
    return "page not found";
  return null;
}
