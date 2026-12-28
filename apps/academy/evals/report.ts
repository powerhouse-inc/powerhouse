// node evals/report.ts --out measured
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { models } from "./subscriptions/agent.ts";
import { digest, suite } from "./subscriptions/images.ts";
import {
  breakdown,
  changedPairs,
  combine,
  inputCoverage,
  totals,
} from "./subscriptions/observations.ts";
import { render } from "./subscriptions/render.ts";

const { values } = parseArgs({
  options: {
    out: { type: "string", default: "subscriptions" },
    include: { type: "string", multiple: true, default: [] },
    "docs-hash": { type: "string" },
  },
});
const studies = [values.out, ...values.include];
if (
  new Set(studies).size !== studies.length ||
  studies.some((name) => !/^[a-zA-Z0-9][\w-]*$/.test(name))
)
  throw new Error("Invalid run name");
const out = join(suite, ".runs", values.out);
const bundles = readdirSync(join(out, "build")).filter((name) =>
  /^[0-9a-f]{64}$/.test(name),
);
const hash =
  values["docs-hash"] ?? (bundles.length === 1 ? bundles[0] : undefined);
if (!hash || !bundles.includes(hash))
  throw new Error("Choose one --docs-hash from " + bundles.join(", "));
for (const run of studies)
  if (digest(join(suite, ".runs", run, "build", hash, "docs")) !== hash)
    throw new Error("The recorded docs bundle has changed in " + run);

const rows = combine(
  out,
  hash,
  values.include.map((run) => join(suite, ".runs", run)),
);
const summary = totals(rows);
const coverage = inputCoverage(rows);
const sections = breakdown(rows, "section");
const tiers = breakdown(rows, "tier");
const write = (file: string, text: string) =>
  writeFileSync(join(out, file), text.trimEnd() + "\n");
const csv = (data: unknown[][]) =>
  data
    .map((row) =>
      row
        .map((value) => '"' + String(value ?? "").replaceAll('"', '""') + '"')
        .join(","),
    )
    .join("\r\n");
for (const kind of ["trials", "controls"] as const) {
  write(
    kind + ".csv",
    csv([
      [
        "id",
        "task",
        "scope",
        "release",
        "tier",
        "goal",
        "primary",
        "included",
        "verified",
        "actor",
        "model",
        "condition",
        "reward",
        "outcome",
        "failed_assertions",
        "observed_page_paths",
        "attempt",
        "regraded_from",
        "ungraded_attempts",
        "superseded_attempts",
        "agent_seconds",
        "seconds",
        "calls",
        "empty_shell_commands",
        "unsuccessful_calls",
        "submitted_patch_bytes",
        "memory_mib",
        "resource_source",
        "image",
        "models_with_reported_usage",
        "launch_attempt",
        "launch_shared_hash",
        "shared_hash",
        "evidence",
      ],
      ...rows.flatMap((r) =>
        r[kind].map((t) => [
          r.task.id,
          r.task.name,
          r.task.scope,
          r.task.release,
          r.task.tier,
          r.task.goal,
          r.task.primary,
          r.included,
          r.verified,
          t.actor,
          t.model,
          t.condition,
          t.reward,
          t.outcome,
          t.failures.join(" | "),
          t.relevantPages.join(" | "),
          t.attempt,
          t.regradedFrom,
          t.ungraded,
          t.superseded,
          t.agentSeconds,
          t.seconds,
          t.calls,
          t.emptyCommands,
          t.unsuccessfulCalls,
          t.patchBytes,
          t.memoryMiB,
          t.resourceSource,
          t.image,
          t.usageModels.join(" | "),
          t.launchAttempt,
          t.launchHash,
          t.sharedHash,
          t.directory,
        ]),
      ),
    ]),
  );
}
write(
  "paired-differences.csv",
  csv([
    [
      "id",
      "task",
      "goal",
      "tier",
      "model",
      "passed_with",
      "primary_page",
      "primary_page_referenced",
      "docs_side_mapped_paths",
      "failure_stage",
      "failed_assertions",
      "failed_patch_bytes",
      "failed_empty_commands",
      "passing_evidence",
      "failing_evidence",
    ],
    ...changedPairs(rows).map(({ task, model, passed, failed, docs }) => [
      task.id,
      task.name,
      task.goal,
      task.tier,
      models[model],
      passed.condition,
      task.primary,
      docs.relevantPages.includes(task.primary!),
      docs.relevantPages.join(" | "),
      failed.outcome,
      failed.failures.join(" | "),
      failed.patchBytes,
      failed.emptyCommands,
      passed.directory,
      failed.directory,
    ]),
  ]),
);
write(
  "breakdown.csv",
  csv([
    [
      "group",
      "name",
      "tasks",
      "matched",
      "model",
      "with_docs",
      "without_docs",
      "difference_pp",
      "both",
      "with_only",
      "without_only",
      "neither",
    ],
    ...Object.entries({ section: sections, tier: tiers }).flatMap(
      ([group, buckets]) =>
        buckets.flatMap((b) =>
          b.scores.map((s) => [
            group,
            b.name,
            b.tasks,
            b.matched,
            models[s.model],
            s.docs,
            s.stripped,
            s.differencePP,
            s.both,
            s.withOnly,
            s.withoutOnly,
            s.neither,
          ]),
        ),
    ),
  ]),
);
write(
  "comparison.json",
  JSON.stringify(
    { docsHash: hash, studies, models, summary, sections, tiers, rows },
    null,
    2,
  ),
);
write("comparison.html", render(summary, rows, hash));
write(
  "comparison.md",
  [
    "# Academy docs-next comparison",
    "",
    `${summary.completed} of ${summary.trials} model runs graded. ${summary.expectedControls} of ${summary.controls} controls had the expected outcome. ${summary.matched} main-suite tasks have all six grades and all controls verified.`,
    "",
    "| Model | With docs | Without docs | Difference in percentage points | Passed both | Only with docs | Only without docs | Neither |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...summary.scores.map(
      (s) =>
        `| ${models[s.model]} | ${s.docs}/${s.total} | ${s.stripped}/${s.total} | ${s.differencePP ?? "—"} | ${s.both} | ${s.withOnly} | ${s.withoutOnly} | ${s.neither} |`,
    ),
    "",
    "Each pair compares one fresh project per condition. The first valid attempt counts even when it fails. " +
      "The stripped project also removes the CLI’s docs pointers and any installed skills. The scores describe this bundle and these tasks. " +
      "A single pair cannot establish that a particular page caused a result.",
    "",
    ...(coverage ? [coverage.note, ""] : []),
    `${summary.ungraded} trials have only ungraded attempts and ${summary.pending} have no finished attempt for this version. ${summary.excludedAttempts} individual attempts were ungraded or superseded. ${summary.regraded} grades were obtained by replaying saved submissions.`,
    "",
    `The results compare subscription clients with the indicated model selected. In ${summary.auxiliaryUsage} graded trials the client also reported usage of an additional model. Each project had two CPUs. Memory was matched within a task. ${summary.profiles.map((p) => p.tasks + " tasks at " + p.memoryMiB + " MiB").join(", ")}.`,
    "",
    "## Time and tool use on successful pairs",
    "",
    "For each client, both conditions must pass the same task and report a duration. Medians cover the client run, including tools and excluding grading. The task set can differ between clients. Concurrent work can affect elapsed time.",
    "",
    "| Client | Pairs | Seconds with docs | Seconds without docs | Calls with docs | Calls without docs |",
    "| --- | ---: | ---: | ---: | ---: | ---: |",
    ...summary.effort.map(
      (e) =>
        `| ${models[e.model]} | ${e.tasks} | ${e.docsSeconds ?? "—"} | ${e.strippedSeconds ?? "—"} | ${e.docsCalls ?? "—"} | ${e.strippedCalls ?? "—"} |`,
    ),
    "",
    "## Page references in trials with docs",
    "",
    "Each matched task counts once per client. A successful project command or file read can name a mapped page without the client using it. Indirect reads may leave no matching path. The last two columns split failures by whether any mapped path appeared.",
    "",
    "| Client | Primary page | Supporting only | No mapped path | Failed with a path | Failed without a path |",
    "| --- | ---: | ---: | ---: | ---: | ---: |",
    ...summary.references.map(
      (r) =>
        `| ${models[r.actor]} | ${r.primary} | ${r.supportingOnly} | ${r.absent} | ${r.failedWithReference} | ${r.failedWithoutReference} |`,
    ),
    "",
    "## Client diagnostics",
    "",
    "Counts include all graded trials, including separate checks. An empty command asks the project shell to do nothing. A saved patch records file changes and additions. A task that writes to a live service may succeed with an empty patch. These observations never change the score.",
    "",
    "| Client | Graded | Sent an empty shell command | Failed with no file changes | Both |",
    "| --- | ---: | ---: | ---: | ---: |",
    ...summary.clients.map(
      (c) =>
        `| ${models[c.actor]} | ${c.graded} | ${c.emptyCommands} | ${c.failedWithoutPatch} | ${c.both} |`,
    ),
    "",
    "## Results by primary section",
    "",
    "Each cell shows passes with docs and without docs on the same tasks. A task counts under its primary page only. Supporting pages may also have helped.",
    "",
    "| Section | Matched / planned | Haiku | Sonnet | Luna |",
    "| --- | ---: | ---: | ---: | ---: |",
    ...sections.map(
      (b) =>
        `| ${b.name} | ${b.matched}/${b.tasks} | ${b.scores.map((s) => (s.total ? s.docs + " / " + s.stripped : "—")).join(" | ")} |`,
    ),
    "",
    "The CLI dispatch exercise (D02) and the version-specific Studio exercise (E01) appear only in the task results. " +
      "Observed page paths show successful tool commands referencing a mapped file. They cannot establish what the agent read.",
    "",
    "See [task results](comparison.html), [pairs with different outcomes](paired-differences.csv), [model trials](trials.csv), [controls](controls.csv), [section and tier results](breakdown.csv) and [machine-readable results](comparison.json).",
    "",
    "Docs bundle SHA-256 " + hash,
  ].join("\n"),
);
console.log(JSON.stringify(summary, null, 2));
