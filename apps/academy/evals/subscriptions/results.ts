import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  metadataField,
  metadataPages,
  metadataTier,
} from "../task-metadata.ts";
import { models, type Model } from "./agent.ts";
import { digest, runtime, suite } from "./images.ts";
import type { Run, trial } from "./trial.ts";

export type Attempt = Awaited<ReturnType<typeof trial>>;
export type Cell = Omit<Run, "attempt">;
export const modelNames = Object.keys(models) as Model[];
export const conditions = ["docs", "no-docs"] as const;

export function controls(task: string): Run["actor"][] {
  const broken = readdirSync(join(suite, "tasks", task, "solution/broken"))
    .filter((file) => file.endsWith(".sh"))
    .sort();
  if (!broken.length) throw new Error("No wrong implementations for " + task);
  return [
    "oracle",
    "starter",
    ...broken.map((file) => `broken-${file.slice(0, -3)}` as const),
  ];
}

export function catalog() {
  return readdirSync(join(suite, "tasks"), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map(({ name }) => {
      const dir = join(suite, "tasks", name);
      const toml = readFileSync(join(dir, "task.toml"), "utf8");
      const id = metadataField(toml, "id");
      const goal = metadataField(toml, "goal");
      const tier = metadataTier(toml);
      const primary = metadataField(toml, "primary");
      const pages = metadataPages(toml);
      const scope = metadataField(toml, "scope");
      const release = runtime(name);
      if (
        !id ||
        !goal ||
        !tier ||
        !pages?.length ||
        !scope ||
        !["docs-next", "studio", "cli"].includes(scope)
      )
        throw new Error("Incomplete task metadata in " + name);
      if (scope !== "cli" && (!primary || !pages.includes(primary)))
        throw new Error("Missing primary page in " + name);
      return {
        name,
        id,
        goal,
        tier,
        primary,
        pages,
        scope,
        release,
        controls: controls(name),
        hash: digest(dir),
      };
    })
    .sort(
      (a, b) =>
        Number(a.id !== a.name) - Number(b.id !== b.name) ||
        a.id.localeCompare(b.id),
    );
}
export type Task = ReturnType<typeof catalog>[number];

export function attempts(out: string, cell: Cell) {
  const dir = join(out, "trials", cell.task, cell.condition, cell.actor);
  const numbers = existsSync(dir)
    ? readdirSync(dir)
        .filter((s) => /^[1-9]\d*$/.test(s))
        .map(Number)
        .sort((a, b) => a - b)
    : [];
  const results = numbers.flatMap((attempt) => {
    const file = join(dir, String(attempt), "result.json");
    if (!existsSync(file)) return [];
    const record: Omit<Attempt, "runtime" | "memoryMiB"> &
      Partial<Pick<Attempt, "runtime" | "memoryMiB">> = JSON.parse(
      readFileSync(file, "utf8"),
    );
    // Early exports kept the launch settings outside the trial. Import only
    // missing environment metadata. The original verdict is immutable.
    const context = join(dir, String(attempt), "context.json");
    const provenance = existsSync(context)
      ? JSON.parse(readFileSync(context, "utf8"))
      : {};
    const result: Attempt = {
      ...record,
      runtime: record.runtime ?? provenance.runtime,
      memoryMiB: record.memoryMiB ?? provenance.memoryMiB,
    };
    if (
      result.task !== cell.task ||
      result.actor !== cell.actor ||
      result.condition !== cell.condition ||
      result.attempt !== attempt
    )
      throw new Error("Mismatched trial " + file);
    return [result];
  });
  return { results, next: (numbers.at(-1) ?? 0) + 1 };
}

// Retain the earliest completed observation, regardless of whether it passed.
// A rerun cannot erase a legitimate failure. A changed task is a new experiment.
export function firstValid(results: Attempt[], hash: string, docsHash: string) {
  return results
    .filter(
      (r) =>
        compatible(r, hash, docsHash) &&
        r.error === null &&
        (r.reward === 0 || r.reward === 1),
    )
    .sort((a, b) => a.attempt - b.attempt)
    .at(0);
}

export function compatible(r: Attempt, hash: string, docsHash: string) {
  return (
    r.taskHash === hash &&
    r.docsHash === docsHash &&
    r.model ===
      (Object.hasOwn(models, r.actor) ? models[r.actor as Model] : null) &&
    r.runtime === runtime(r.task)
  );
}

export function expected(result: Attempt) {
  if (result.model) return result.reward !== null;
  if (result.actor === "oracle") return result.reward === 1;
  if (result.actor === "starter") return result.reward === 0;
  return (
    result.reward === 0 && result.reason === "the hidden grader test failed"
  );
}

export function pairs(
  rows: Array<{ docs: number | null; stripped: number | null }>,
) {
  const complete = rows.filter(
    (row) => row.docs !== null && row.stripped !== null,
  );
  const count = (withDocs: number, withoutDocs: number) =>
    complete.filter(
      (row) => row.docs === withDocs && row.stripped === withoutDocs,
    ).length;
  const both = count(1, 1);
  const helped = count(1, 0);
  const reversed = count(0, 1);
  return {
    total: complete.length,
    docs: both + helped,
    stripped: both + reversed,
    both,
    withOnly: helped,
    withoutOnly: reversed,
    neither: count(0, 0),
    differencePP: complete.length
      ? Math.round((1000 * (helped - reversed)) / complete.length) / 10
      : null,
  };
}
