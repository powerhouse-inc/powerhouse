import { existsSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { docsPageIdsFrom } from "../summary.ts";
import { events, type Model } from "./agent.ts";
import {
  attempts,
  catalog,
  compatible,
  conditions,
  expected,
  firstValid,
  modelNames,
  pairs,
  type Attempt,
  type Task,
} from "./results.ts";
import type { Run } from "./trial.ts";

export function outcome(record?: Attempt) {
  if (!record) return "pending";
  if (record.reward === null) {
    const why = record.error ?? "";
    if (/quota|credits|usage limit|limit reached|rate.limit|billing/i.test(why))
      return "subscription";
    if (/time limit|timed out/i.test(why)) return "timeout";
    if (/out of memory|exit 137/i.test(why)) return "memory";
    if (/invalid grader/i.test(why)) return "grader";
    return "ungraded";
  }
  if (record.reward) return "passed";
  switch (record.reason) {
    case "pnpm run tsc failed":
      return "type check";
    case "the project's tests failed":
      return "project tests";
    case "a required project module is missing":
      return "missing module";
    case "the hidden grader test failed":
      return "behavior";
    default:
      return "failed";
  }
}

function observation(
  out: string,
  docsHash: string,
  task: Task,
  actor: Run["actor"],
  condition: Run["condition"],
) {
  const cell = { task: task.name, actor, condition };
  const { results } = attempts(out, cell);
  const current = results.filter((r) => compatible(r, task.hash, docsHash));
  const valid = firstValid(current, task.hash, docsHash);
  const entry = valid ?? current.at(-1);
  // The hash recorded by a subsequent grader describes that replay, not
  // the client launch. Follow the recorded chain to the actual submission.
  let launch = entry;
  while (launch?.regradedFrom != null) {
    const prior = launch.regradedFrom;
    const source = results.find((r) => r.attempt === prior);
    if (
      !source ||
      source.attempt >= launch.attempt ||
      source.model !== launch.model ||
      source.docsHash !== launch.docsHash ||
      source.memoryMiB !== launch.memoryMiB ||
      source.runtime !== launch.runtime
    )
      throw new Error(
        "Invalid replay source for " +
          task.name +
          "/" +
          actor +
          "/" +
          condition,
      );
    launch = source;
  }
  const directory = join(
    "trials",
    task.name,
    condition,
    actor,
    String(entry?.attempt),
  );
  const path = join(out, directory);
  const calls = entry?.model ? events(path) : [];
  const agentPath = join(path, "agent.json");
  const info =
    entry?.model && existsSync(agentPath)
      ? JSON.parse(readFileSync(agentPath, "utf8"))
      : {};
  const usageModels = Object.keys(info.modelUsage ?? {});
  const patch = join(path, "changes.patch");
  const shell = calls.filter(
    (call) => call.server === "project" && call.tool === "shell",
  );
  // Each project shell starts in the project directory. Only record explicit
  // paths to known pages in successful calls. A reference cannot prove use.
  const bundle = join(out, "build", docsHash, "docs");
  const explicit = calls
    .filter(
      (e) =>
        e.ok &&
        e.server === "project" &&
        (e.tool === "shell" || e.tool === "read_file"),
    )
    .flatMap((e) => docsPageIdsFrom(bundle, e.command ?? e.path ?? ""));
  const pages = [...new Set(explicit)].filter((page) =>
    task.pages.includes(page),
  );
  const report = join(path, "verifier/hidden.json");
  const failures: string[] = [];
  if (valid && !valid.reward && existsSync(report)) {
    const data = JSON.parse(readFileSync(report, "utf8"));
    for (const file of data.testResults ?? [])
      for (const test of file.assertionResults ?? [])
        if (test.status === "failed")
          failures.push(test.fullName || test.title);
  }
  return {
    ...cell,
    outcome: outcome(entry),
    reward: valid?.reward ?? null,
    controlOK: !!valid && expected(valid),
    attempt: entry?.attempt ?? null,
    regradedFrom: entry?.regradedFrom ?? null,
    image: entry?.image ?? null,
    launchAttempt: launch?.attempt ?? null,
    launchHash: launch?.sharedHash ?? null,
    resourceSource: !launch
      ? null
      : existsSync(join(path, "..", String(launch.attempt), "context.json"))
        ? "launch record"
        : "trial",
    directory: entry ? directory : null,
    failures,
    relevantPages: pages,
    seconds: entry?.seconds ?? null,
    agentSeconds: entry?.agentSeconds ?? null,
    calls: calls.length,
    emptyCommands: shell.filter((call) => !call.command?.trim()).length,
    unsuccessfulCalls: calls.filter((call) => !call.ok).length,
    patchBytes: entry?.model && existsSync(patch) ? statSync(patch).size : null,
    model: entry?.model ?? null,
    usageModels,
    sharedHash: entry?.sharedHash ?? null,
    memoryMiB: entry?.memoryMiB ?? null,
    ungraded: current.filter((attempt) => attempt.reward === null).length,
    superseded: results.length - current.length,
  };
}

export function observations(out: string, docsHash: string) {
  return catalog().map((task) => {
    const controls = task.controls.map((actor) =>
      observation(out, docsHash, task, actor, "docs"),
    );
    const trials = modelNames.flatMap((actor) =>
      conditions.map((condition) =>
        observation(out, docsHash, task, actor, condition),
      ),
    );
    const verified = controls.every((c) => c.controlOK);
    const sameMemory = new Set(trials.map((t) => t.memoryMiB)).size === 1;
    // Some early clients recorded both arms in a launch log. Do not combine
    // an arm from that format with a pinned arm for the same client.
    const sameProtocol =
      new Set(trials.map((t) => t.sharedHash).filter(Boolean)).size <= 1 &&
      new Set(trials.map((t) => t.launchHash).filter(Boolean)).size <= 1 &&
      trials.every(
        (t) => t.launchHash || t.resourceSource === "launch record",
      ) &&
      modelNames.every((actor) => {
        const pair = trials.filter((t) => t.actor === actor);
        return pair[0]!.launchHash === pair[1]!.launchHash;
      });
    const complete =
      trials.every((t) => t.reward !== null && t.memoryMiB) &&
      sameMemory &&
      sameProtocol;
    return {
      task,
      controls,
      trials,
      verified,
      complete,
      included: task.scope === "docs-next" && verified && complete,
    };
  });
}
export type Observation = ReturnType<typeof observations>[number];

// Report how a comparison using only individually recorded inputs differs.
// Early launch logs provide runtime and memory but cannot prove the code hash.
export function inputCoverage(rows: Observation[]) {
  const matched = rows.filter((row) => row.included);
  const recorded = matched.filter((row) =>
    row.trials.every((t) => t.launchHash),
  );
  if (recorded.length === matched.length) return null;
  const missing = matched
    .flatMap((row) => row.trials)
    .filter((t) => !t.launchHash);
  const subset = scores(recorded);
  const counts = subset.map(
    (s) =>
      `${s.model[0]!.toUpperCase()}${s.model.slice(1)} ${s.docs} / ${s.stripped}`,
  );
  return {
    note:
      `${missing.length} trials used earlier launch records without a shared code hash at launch. On ${recorded.length} of ${matched.length} matched tasks, all six launches recorded the same hash for that task.` +
      (recorded.length
        ? ` Passes with docs / without docs on that subset were ${counts.join(", ")}. Task difficulty may differ from the full set.`
        : ""),
    scores: subset,
  };
}

// A set of tasks with its own grader pin can be measured separately. Never
// combine different attempts or conditions for the same task across studies.
export function combine(
  out: string,
  docsHash: string,
  additional: string[] = [],
) {
  const primary = observations(out, docsHash);
  if (!additional.length) return primary;
  const groups = additional.map((dir) => ({
    dir,
    rows: observations(dir, docsHash),
  }));
  const started = (row: Observation) =>
    [...row.trials, ...row.controls].some((t) => t.attempt !== null);
  return primary.map((row, index) => {
    const matches = groups.filter(({ rows }) => started(rows[index]!));
    if (matches.length + Number(started(row)) > 1)
      throw new Error(
        "The same task was run in multiple studies: " + row.task.name,
      );
    if (!matches.length) return row;
    const { dir, rows } = matches[0]!;
    const other = rows[index]!;
    if (other.task.hash !== row.task.hash || other.task.name !== row.task.name)
      throw new Error("Task changed while reporting " + row.task.name);
    for (const trial of [...other.controls, ...other.trials])
      if (trial.directory)
        trial.directory = relative(out, join(dir, trial.directory));
    return other;
  });
}

function clientPair(row: Observation, model: Model) {
  const find = (condition: Run["condition"]) =>
    row.trials.find((t) => t.actor === model && t.condition === condition);
  return { docs: find("docs"), stripped: find("no-docs") };
}

export function comparison(rows: Observation[], model: Model) {
  return pairs(
    rows.map((row) => {
      const { docs, stripped } = clientPair(row, model);
      return { docs: docs?.reward ?? null, stripped: stripped?.reward ?? null };
    }),
  );
}

// Expose the individual wins and losses behind the change in pass rate.
// A page named by the client with docs is relevant in either direction.
export function changedPairs(rows: Observation[]) {
  return rows
    .filter((row) => row.included)
    .flatMap((row) =>
      modelNames.flatMap((model) => {
        const { docs, stripped } = clientPair(row, model);
        if (
          docs?.reward == null ||
          stripped?.reward == null ||
          docs.reward === stripped.reward
        )
          return [];
        return [
          {
            task: row.task,
            model,
            docs,
            passed: docs.reward ? docs : stripped,
            failed: docs.reward ? stripped : docs,
          },
        ];
      }),
    );
}

function scores(rows: Observation[]) {
  return modelNames.map((model) => ({ model, ...comparison(rows, model) }));
}

function median(values: number[]) {
  if (!values.length) return null;
  values.sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  const lower = values.length % 2 ? middle : middle - 1;
  const value = (values[lower]! + values[middle]!) / 2;
  return Math.round(value * 10) / 10;
}

// A client can finish quickly by giving up. Compare time and tool use only
// for the same tasks completed successfully on both sides of a pair.
export function effort(rows: Observation[], model: Model) {
  const pairs = rows.flatMap((row) => {
    if (!row.included) return [];
    const { docs, stripped } = clientPair(row, model);
    if (
      docs?.reward !== 1 ||
      stripped?.reward !== 1 ||
      !docs.agentSeconds ||
      !stripped.agentSeconds
    )
      return [];
    return [
      {
        docsSeconds: docs.agentSeconds,
        strippedSeconds: stripped.agentSeconds,
        docsCalls: docs.calls,
        strippedCalls: stripped.calls,
      },
    ];
  });
  return {
    model,
    tasks: pairs.length,
    docsSeconds: median(pairs.map((p) => p.docsSeconds)),
    strippedSeconds: median(pairs.map((p) => p.strippedSeconds)),
    docsCalls: median(pairs.map((p) => p.docsCalls)),
    strippedCalls: median(pairs.map((p) => p.strippedCalls)),
  };
}

// Each task contributes once, under its declared primary page. Supporting
// references are useful for diagnosis but would double count the same result.
export function breakdown(rows: Observation[], by: "section" | "tier") {
  const groups = new Map<string, Observation[]>();
  for (const row of rows) {
    if (row.task.scope !== "docs-next") continue;
    const key =
      by === "tier" ? row.task.tier : row.task.primary!.split("/")[0]!;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }
  return [...groups]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, entries]) => {
      const included = entries.filter((row) => row.included);
      return {
        name,
        tasks: entries.length,
        matched: included.length,
        scores: scores(included),
      };
    });
}

export function totals(rows: Observation[]) {
  const trials = rows.flatMap((row) => row.trials);
  const controls = rows.flatMap((row) => row.controls);
  const included = rows.filter((row) => row.included);
  return {
    tasks: rows.length,
    verified: rows.filter((row) => row.verified).length,
    controls: controls.length,
    expectedControls: controls.filter((c) => c.controlOK).length,
    attemptedControls: controls.filter((c) => c.attempt !== null).length,
    trials: trials.length,
    completed: trials.filter((t) => t.reward !== null).length,
    pending: trials.filter((t) => t.attempt === null).length,
    ungraded: trials.filter((t) => t.attempt !== null && t.reward === null)
      .length,
    excludedAttempts: trials.reduce((n, t) => n + t.superseded + t.ungraded, 0),
    regraded: trials.filter((t) => t.reward !== null && t.regradedFrom !== null)
      .length,
    auxiliaryUsage: trials.filter(
      (t) =>
        t.reward !== null && t.usageModels.some((model) => model !== t.model),
    ).length,
    matched: included.length,
    references: modelNames.map((actor) => {
      const counts = {
        actor,
        primary: 0,
        supportingOnly: 0,
        absent: 0,
        failedWithReference: 0,
        failedWithoutReference: 0,
      };
      for (const row of included) {
        const trial = row.trials.find(
          (t) => t.actor === actor && t.condition === "docs",
        )!;
        if (!trial.relevantPages.length) {
          counts.absent++;
          if (trial.reward === 0) counts.failedWithoutReference++;
        } else {
          if (trial.relevantPages.includes(row.task.primary!)) counts.primary++;
          else counts.supportingOnly++;
          if (trial.reward === 0) counts.failedWithReference++;
        }
      }
      return counts;
    }),
    clients: modelNames.map((actor) => {
      const graded = trials.filter(
        (t) => t.actor === actor && t.reward !== null,
      );
      return {
        actor,
        graded: graded.length,
        emptyCommands: graded.filter((t) => t.emptyCommands > 0).length,
        failedWithoutPatch: graded.filter(
          (t) => !t.reward && t.patchBytes === 0,
        ).length,
        both: graded.filter(
          (t) => !t.reward && t.patchBytes === 0 && t.emptyCommands > 0,
        ).length,
      };
    }),
    scores: scores(included),
    effort: modelNames.map((model) => effort(included, model)),
    profiles: [...new Set(included.map((r) => r.trials[0]!.memoryMiB!))]
      .sort((a, b) => a - b)
      .map((memoryMiB) => ({
        memoryMiB,
        tasks: included.filter((r) => r.trials[0]!.memoryMiB === memoryMiB)
          .length,
      })),
  };
}
