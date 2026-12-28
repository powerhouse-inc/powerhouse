import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect } from "vitest";
import type { JsonTestResults } from "vitest/node";

const grader = path.resolve(import.meta.dirname, "..");
const project = path.resolve(grader, "..");
const scratch = mkdtempSync(path.join(tmpdir(), "reducer-check-"));

export function runTests(
  directory: string,
  config: string,
  args: string[],
  env: Record<string, string>,
) {
  const result = spawnSync(
    "pnpm",
    [
      "exec",
      "vitest",
      "run",
      directory,
      "--config",
      path.join(grader, config),
      ...args,
    ],
    {
      cwd: project,
      encoding: "utf8",
      env: { ...process.env, ...env },
      timeout: 150_000,
    },
  );
  if (result.error) throw result.error;
  return {
    status: result.status,
    output: `${result.stdout}${result.stderr}`.slice(-4000),
  };
}

export function checkReducerTests(directory: string, mutant: string) {
  const report = path.join(scratch, `${mutant}.json`);
  const log = path.join(scratch, `${mutant}.log`);
  const { status, output } = runTests(
    directory,
    "mutants.config.ts",
    ["--reporter=json", `--outputFile=${report}`],
    { REDUCER_MUTANT: mutant, REDUCER_MUTANT_LOG: log },
  );
  expect(existsSync(report), output).toBe(true);
  const json: JsonTestResults = JSON.parse(readFileSync(report, "utf8"));
  if (mutant === "none") {
    expect(status, output).toBe(0);
    expect(
      json.numPassedTests,
      `No passing tests in ${directory}.`,
    ).toBeGreaterThan(0);
    return;
  }

  const calls = existsSync(log)
    ? readFileSync(log, "utf8")
        .split("\n")
        .filter((name) => name === mutant)
    : [];
  expect(
    calls.length,
    `No test reached ${mutant} in ${directory}.\n${output}`,
  ).toBeGreaterThan(0);
  const failures = json.testResults.flatMap((suite) =>
    suite.assertionResults.flatMap((test) => {
      if (test.status !== "failed") return [];
      const message = test.failureMessages?.find((failure) =>
        /^AssertionError(?: \[ERR_ASSERTION\])?:/.test(failure),
      );
      return message
        ? [
            {
              file: path.relative(project, suite.name),
              test: test.fullName,
              assertion: message.split("\n")[0],
            },
          ]
        : [];
    }),
  );
  console.info(
    JSON.stringify({ mutant, changedCalls: calls.length, failures }),
  );
  expect(
    failures.length,
    `No assertion caught ${mutant} in ${directory}.\n${output}`,
  ).toBeGreaterThan(0);
  expect(status, output).toBe(1);
}
