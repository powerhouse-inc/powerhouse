// Hidden grader: test.sh copies it into the project and runs it with the
// project's Vitest. It checks that the model's code is as the task left it,
// runs the agent's tests in document-models/reading-list/ with the coverage
// settings `ph init` writes, then runs them again with each mutant in
// reducer-mutants.ts and expects a test to fail each time.
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkReducerTests, runTests } from "./grader-kit/reducer-check.js";

const project = path.resolve(import.meta.dirname, "..");
const tests = "document-models/reading-list/v1/tests";

describe("the reading-list model", () => {
  it("leaves model code and vitest.config.ts unchanged", () => {
    const paths = ["document-models/reading-list", "vitest.config.ts"];
    for (const args of [
      ["diff", "--name-only", "refs/ph-evals/start"],
      ["ls-files", "--others", "--exclude-standard"],
    ]) {
      const diff = spawnSync("git", [...args, "--", ...paths], {
        cwd: project,
        encoding: "utf8",
      });
      expect(diff.status, diff.stderr).toBe(0);
      const changed = diff.stdout
        .split("\n")
        .filter((file) => file && !file.startsWith(`${tests}/`));
      expect(
        changed,
        "Only add model tests and keep the existing Vitest config.",
      ).toEqual([]);
    }
  });
});

describe("the reading-list tests", { timeout: 180_000 }, () => {
  it("keep reducer coverage at 95%", () => {
    const run = runTests(tests, "coverage.config.ts", ["--coverage"], {
      COVERAGE_DIR: mkdtempSync(path.join(tmpdir(), "coverage-")),
    });
    expect(run.status, run.output).toBe(0);
  });

  it("pass with the reducers as written", () => {
    checkReducerTests(tests, "none");
  });

  it.each([
    { mutant: "addBook:skip", description: "ADD_BOOK doesn't add the book" },
    {
      mutant: "addBook:swap",
      description: "ADD_BOOK swaps the book's title and author",
    },
    {
      mutant: "addBook:duplicate",
      description: "ADD_BOOK accepts an id that is already in the list",
    },
    { mutant: "removeBook:skip", description: "REMOVE_BOOK does nothing" },
    {
      mutant: "removeBook:other",
      description: "REMOVE_BOOK removes another book than the one named",
    },
    {
      mutant: "removeBook:missing",
      description: "REMOVE_BOOK accepts an id that isn't in the list",
    },
    { mutant: "renameBook:skip", description: "RENAME_BOOK does nothing" },
    {
      mutant: "renameBook:other",
      description: "RENAME_BOOK renames another book than the one named",
    },
    {
      mutant: "renameBook:author",
      description: "RENAME_BOOK writes the new title to the author",
    },
    {
      mutant: "renameBook:missing",
      description: "RENAME_BOOK accepts an id that isn't in the list",
    },
  ])("fail when $description", ({ mutant }) => {
    checkReducerTests(tests, mutant);
  });
});
