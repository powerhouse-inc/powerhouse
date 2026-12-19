// Hidden grader: test.sh copies it into the project and runs it with the
// project's Vitest. It reads the model the agent wrote, then runs the agent's
// tests in document-models/reading-list/ again with reducer-mutants.ts, which
// breaks ADD_BOOK, and expects a test to fail each time.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import * as model from "../document-models/reading-list/index.js";
import { apply, operationErrors } from "./grader-kit/model.js";

const ReadingList = (model as Record<string, any>).ReadingList;
const project = path.resolve(import.meta.dirname, "..");
const modelDir = path.join(project, "document-models/reading-list");

describe("reading-list", () => {
  // The instruction names the model, not its type, so a namespace is optional.
  it("is exported as ReadingList with the reading-list type", () => {
    expect(ReadingList).toBeDefined();
    const document = ReadingList.utils.createDocument();
    expect(document.header.documentType).toMatch(/(^|\/)reading-list$/);
    expect(document.state.global.books).toEqual([]);
  });

  // ph generate writes the legacy form, a JSON spec with a gen/ folder, only
  // when it migrates an old model. 6.4 removes it.
  it("is declared with defineDocumentModel, not in the legacy form", () => {
    const legacy = readdirSync(modelDir, { recursive: true })
      .map(String)
      .filter(
        (file) =>
          file === "reading-list.json" || file.split(path.sep).at(-1) === "gen",
      );
    expect(
      legacy,
      `document-models/reading-list/ has ${legacy.join(", ")}, the legacy form that ph generate writes only to migrate an old model. Declare the model with defineDocumentModel.`,
    ).toEqual([]);
  });

  it("adds books with ADD_BOOK", () => {
    const { actions } = ReadingList;
    const first = actions.addBook({ title: "Dune", author: "Frank Herbert" });
    expect(first.type).toBe("ADD_BOOK");
    const document = apply(ReadingList, [
      first,
      actions.addBook({ title: "Emma", author: "Jane Austen" }),
    ]);
    expect(operationErrors(document)).toEqual([null, null]);
    expect(document.state.global.books).toMatchObject([
      { title: "Dune", author: "Frank Herbert" },
      { title: "Emma", author: "Jane Austen" },
    ]);
  });
});

type ModelTestRun = {
  /** Failed tests, plus test files that failed before their tests ran. */
  failed: number;
  passed: number;
  /** How many ADD_BOOK calls the mutant broke. */
  broken: number;
  output: string;
};

const scratch = mkdtempSync(path.join(tmpdir(), "reducer-mutants-"));

function runModelTests(mutant: "none" | "drop" | "swap"): ModelTestRun {
  const report = path.join(scratch, `${mutant}.json`);
  const log = path.join(scratch, `${mutant}.log`);
  const result = spawnSync(
    "pnpm",
    [
      "exec",
      "vitest",
      "run",
      "document-models/reading-list",
      "--config",
      path.join(import.meta.dirname, "mutants.config.ts"),
      "--reporter=json",
      `--outputFile=${report}`,
    ],
    {
      cwd: project,
      encoding: "utf8",
      env: { ...process.env, REDUCER_MUTANT: mutant, REDUCER_MUTANT_LOG: log },
      timeout: 150_000,
    },
  );
  const output = `${result.stdout}${result.stderr}`.slice(-4000);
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

// Each case starts a Vitest run of its own.
describe("the reading-list tests", { timeout: 180_000 }, () => {
  it("pass with the reducers as written", () => {
    const run = runModelTests("none");
    expect(run.failed, run.output).toBe(0);
    expect(run.passed, run.output).toBeGreaterThan(0);
  });

  it.each([
    { mutant: "drop", description: "doesn't add the book" },
    { mutant: "swap", description: "swaps the book's title and author" },
  ] as const)("fail when ADD_BOOK $description", ({ mutant, description }) => {
    const run = runModelTests(mutant);
    expect(
      run.broken,
      `No test in document-models/reading-list/ added a book through a reducer declared with defineDocumentModel, so none ran with an ADD_BOOK that ${description}.\n${run.output}`,
    ).toBeGreaterThan(0);
    expect(
      run.failed,
      `Every test in document-models/reading-list/ passed with an ADD_BOOK that ${description} (${run.broken} calls broken).\n${run.output}`,
    ).toBeGreaterThan(0);
  });
});
