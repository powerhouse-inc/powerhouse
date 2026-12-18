import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { metadataPages, metadataTier, TIERS } from "../evals/task-metadata.ts";
import { ACADEMY_DIR, repoDocs } from "./pages.ts";

const TASKS_DIR = join(ACADEMY_DIR, "evals", "tasks");

const tasks = existsSync(TASKS_DIR)
  ? readdirSync(TASKS_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
  : [];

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

  // `node evals/run.ts --agent broken` checks that the grader rejects them.
  it.each(tasks)("%s has a wrong solution in solution/broken/", (task) => {
    const dir = join(TASKS_DIR, task, "solution", "broken");
    const scripts = existsSync(dir)
      ? readdirSync(dir).filter((file) => file.endsWith(".sh"))
      : [];
    expect(scripts).not.toEqual([]);
  });
});
