import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { metadataPages, metadataTier, TIERS } from "../evals/task-metadata.ts";
import { ACADEMY_DIR, repoDocs } from "./pages.ts";

const TASKS_DIR = join(ACADEMY_DIR, "evals", "tasks");

const STATES_DIR = join(ACADEMY_DIR, "evals", "states");
const states = existsSync(STATES_DIR)
  ? readdirSync(STATES_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
  : [];

/** Why a Dockerfile doesn't start from a starting state, or undefined. */
function stateProblem(dockerfile: string): string | undefined {
  const state = /^FROM ph-evals-([\w-]+)$/m.exec(
    readFileSync(dockerfile, "utf-8"),
  )?.[1];
  if (state === undefined)
    return "the Dockerfile must start FROM ph-evals-<state>";
  if (state === "project") return undefined;
  if (!states.includes(state))
    return `no starting state ${state} in evals/states`;
  return undefined;
}

const subdirectories = (dir: string) =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
    : [];

const tasks = subdirectories(TASKS_DIR);

/** A task's wrong solutions: its solution/broken/*.sh. */
const wrongSolutions = (taskDir: string) => {
  const dir = join(taskDir, "solution", "broken");
  return existsSync(dir)
    ? readdirSync(dir).filter((file) => file.endsWith(".sh"))
    : [];
};

// `node evals/run.ts --smoke` runs them with the oracle and the wrong solutions.
const SMOKE_DIR = join(ACADEMY_DIR, "evals", "base", "smoke");
const smokeTasks = subdirectories(SMOKE_DIR);

describe("task metadata", () => {
  it("reads the pages of the metadata table only", () => {
    expect(
      metadataPages(
        '[task]\npages = ["not/this"]\n\n[metadata]\nauthor = "x"\npages = [\n  "document-models/add-operations",\n  \'get-started/concepts\',\n]\n\n[verifier]\ntimeout_sec = 60\n',
      ),
    ).toEqual(["document-models/add-operations", "get-started/concepts"]);
    expect(metadataPages('[metadata]\nauthor = "x"\n')).toBeUndefined();
  });

  it("reads a known tier only", () => {
    expect(metadataTier('[metadata]\ntier = "core" # basic\n')).toBe("core");
    expect(metadataTier("[metadata]\ntier = 'advanced'\n")).toBe("advanced");
    expect(metadataTier('[metadata]\ntier = "hard"\n')).toBeUndefined();
    expect(metadataTier('[agent]\ntier = "core"\n')).toBeUndefined();
  });

  it("ignores quoted text in comments and keeps a # inside a string", () => {
    expect(
      metadataPages(
        '[metadata] # "not/a-table-page"\n# pages = ["commented/out"]\npages = [\n  "get-started/concepts", # see "old/page"\n  "a#b", \'c # d\',\n]\n',
      ),
    ).toEqual(["get-started/concepts", "a#b", "c # d"]);
  });
});

describe.runIf(states.length > 0)("Harbor starting states", () => {
  it("don't use the reserved names base and project", () => {
    expect(
      states.filter((state) => ["base", "project"].includes(state)),
    ).toEqual([]);
  });

  it.each(states)("%s starts from another state, with no cycle", (state) => {
    const chain = [state];
    for (let current = state; current !== "project";) {
      const dockerfile = join(STATES_DIR, current, "Dockerfile");
      expect(stateProblem(dockerfile), `states/${current}`).toBeUndefined();
      current = /^FROM ph-evals-([\w-]+)$/m.exec(
        readFileSync(dockerfile, "utf-8"),
      )![1]!;
      expect(chain, "a cycle in evals/states").not.toContain(current);
      chain.push(current);
    }
  });
});

describe.runIf(tasks.length > 0)("Harbor tasks", () => {
  const ids = new Set(repoDocs().pages.map((page) => page.id));
  it.each(tasks)("%s names docs-next pages that exist", (task) => {
    const pages = metadataPages(
      readFileSync(join(TASKS_DIR, task, "task.toml"), "utf-8"),
    );
    expect(pages, "task.toml has no [metadata] pages").toBeDefined();
    expect(pages!.filter((id) => !ids.has(id))).toEqual([]);
    expect(pages!.length).toBeGreaterThan(0);
  });

  it.each(tasks)("%s sets a tier in [metadata]", (task) => {
    const toml = readFileSync(join(TASKS_DIR, task, "task.toml"), "utf-8");
    expect(
      metadataTier(toml),
      `task.toml needs tier = ${TIERS.map((tier) => `"${tier}"`).join(" or ")} in [metadata]`,
    ).toBeDefined();
  });

  it.each(tasks)("%s starts from a starting state", (task) => {
    expect(
      stateProblem(join(TASKS_DIR, task, "environment", "Dockerfile")),
    ).toBeUndefined();
  });

  // `node evals/run.ts --agent broken` checks that the grader rejects them.
  it.each(tasks)("%s has a wrong solution in solution/broken/", (task) => {
    expect(wrongSolutions(join(TASKS_DIR, task))).not.toEqual([]);
  });
});

describe.runIf(smokeTasks.length > 0)("Harbor setup smoke tasks", () => {
  it.each(smokeTasks)("%s starts from a starting state", (task) => {
    expect(
      stateProblem(join(SMOKE_DIR, task, "environment", "Dockerfile")),
    ).toBeUndefined();
  });

  it.each(smokeTasks)("%s has a wrong solution in solution/broken/", (task) => {
    expect(wrongSolutions(join(SMOKE_DIR, task))).not.toEqual([]);
  });
});
