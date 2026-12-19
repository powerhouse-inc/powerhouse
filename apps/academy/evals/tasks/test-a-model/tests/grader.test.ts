// Hidden grader: test.sh copies it into the project and runs it with the
// project's Vitest. It checks that the model's code is as the task left it,
// runs the agent's tests in document-models/reading-list/ with the coverage
// settings `ph init` writes, then runs them again with each mutant in
// reducer-mutants.ts and expects a test to fail each time.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const project = path.resolve(import.meta.dirname, "..");
const scratch = mkdtempSync(path.join(tmpdir(), "test-a-model-"));

function vitest(config: string, args: string[], env: Record<string, string>) {
  const result = spawnSync(
    "pnpm",
    [
      "exec",
      "vitest",
      "run",
      "document-models/reading-list",
      "--config",
      path.join(import.meta.dirname, config),
      ...args,
    ],
    {
      cwd: project,
      encoding: "utf8",
      env: { ...process.env, ...env },
      timeout: 150_000,
    },
  );
  return {
    status: result.status,
    output: `${result.stdout}${result.stderr}`.slice(-4000),
  };
}

describe("the reading-list model", () => {
  it("is as the task left it", () => {
    const diff = spawnSync(
      "git",
      [
        "diff",
        "--name-only",
        "refs/ph-evals/start",
        "--",
        "document-models/reading-list",
      ],
      { cwd: project, encoding: "utf8" },
    );
    expect(diff.status, diff.stderr).toBe(0);
    const changed = diff.stdout
      .split("\n")
      .filter(Boolean)
      .filter(
        (file) => !file.startsWith("document-models/reading-list/v1/tests/"),
      );
    expect(
      changed,
      "The task said not to change the model's code, only to add tests.",
    ).toEqual([]);
  });
});

// Each case starts a Vitest run of its own.
describe("the reading-list tests", { timeout: 180_000 }, () => {
  it("keep reducer coverage at 95%", () => {
    const run = vitest("coverage.config.ts", ["--coverage"], {
      COVERAGE_DIR: path.join(scratch, "coverage"),
    });
    expect(
      run.status,
      `The tests in document-models/reading-list/ fail, or cover the reducers below 95%.\n${run.output}`,
    ).toBe(0);
  });

  type ModelTestRun = {
    /** Failed tests, plus test files that failed before their tests ran. */
    failed: number;
    passed: number;
    /** How many reducer calls the mutant changed. */
    broken: number;
    output: string;
  };

  function runWithMutant(mutant: string): ModelTestRun {
    const name = mutant.replace(":", "-");
    const report = path.join(scratch, `${name}.json`);
    const log = path.join(scratch, `${name}.log`);
    const { output } = vitest(
      "mutants.config.ts",
      ["--reporter=json", `--outputFile=${report}`],
      { REDUCER_MUTANT: mutant, REDUCER_MUTANT_LOG: log },
    );
    if (!existsSync(report)) return { failed: 0, passed: 0, broken: 0, output };
    const json = JSON.parse(readFileSync(report, "utf8"));
    return {
      failed: json.numFailedTests + json.numFailedTestSuites,
      passed: json.numPassedTests,
      broken: existsSync(log)
        ? readFileSync(log, "utf8").split("\n").filter(Boolean).length
        : 0,
      output,
    };
  }

  it("pass with the reducers as written", () => {
    const run = runWithMutant("none");
    expect(run.failed, run.output).toBe(0);
    expect(run.passed, run.output).toBeGreaterThan(0);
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
  ])("fail when $description", ({ mutant, description }) => {
    const run = runWithMutant(mutant);
    expect(
      run.broken,
      `No test in document-models/reading-list/ reached the case where ${description}.\n${run.output}`,
    ).toBeGreaterThan(0);
    expect(
      run.failed,
      `Every test in document-models/reading-list/ passed when ${description} (${run.broken} calls changed).\n${run.output}`,
    ).toBeGreaterThan(0);
  });
});
