// The project owns its tests. It must not decide which verifier tests run.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

// A failing test is a valid observation. A skipped test or a broken verifier
// can't tell us whether the task was completed.
export function outcome(report, expected, status) {
  const suites = report?.testResults;
  if (
    !expected.length ||
    !Array.isArray(suites) ||
    suites.length !== expected.length
  )
    return "invalid";
  let missing = false;
  for (const file of expected) {
    const suite = suites.find((entry) => entry.name === file);
    if (!suite || !Array.isArray(suite.assertionResults)) return "invalid";
    if (!suite.assertionResults.length) {
      // Older tasks statically import required project exports. A missing
      // deliverable can prevent collection before the first assertion.
      if (
        suite.status === "failed" &&
        /(?:Cannot find (?:module|package)|Failed to (?:resolve import|load url))\s+['"]?(?:\.\.\/|\/app\/project\/)(?!node_modules|eval-grader)/i.test(
          suite.message ?? "",
        )
      ) {
        missing = true;
        continue;
      }
      return "invalid";
    }
    if (
      suite.assertionResults.some(
        (test) => !["passed", "failed"].includes(test.status),
      )
    )
      return "invalid";
  }
  const all = suites.flatMap((suite) => suite.assertionResults);
  if (all.length !== report.numTotalTests) return "invalid";
  // These failures interrupt the check before it can prove a behavior.
  const interrupted = [
    /(?:Test|Hook) timed out in [\d,]+\s*ms|Vitest failed to start|Worker exited unexpectedly/i,
    /\[switchboard\] App crashed: KnexTimeoutError: Knex: Timeout acquiring a connection/i,
  ];
  if (
    all.some((test) =>
      test.failureMessages?.some((message) =>
        interrupted.some((pattern) => pattern.test(message)),
      ),
    )
  )
    return "invalid";
  if (missing) return status === 1 ? "missing" : "invalid";
  if (status === 1 && all.some((test) => test.status === "failed"))
    return "failed";
  return status === 0 &&
    report.success === true &&
    suites.every((suite) => suite.status === "passed") &&
    all.every((test) => test.status === "passed")
    ? "passed"
    : "invalid";
}

function run() {
  const expected = readdirSync("/tests")
    .filter((name) => name.endsWith(".test.ts"))
    .map((name) => resolve("eval-grader", name));
  if (!expected.length) throw new Error("No hidden suites supplied");
  const dir = mkdtempSync(join(tmpdir(), "verifier-"));
  const config = join(dir, "vitest.config.mjs");
  const output = "/logs/verifier/hidden.json";
  writeFileSync(
    config,
    `export default { resolve: { tsconfigPaths: true }, test: {
    include: ["eval-grader/*.test.ts"], passWithNoTests: false, allowOnly: false,
    maxWorkers: 1, testTimeout: 60000, hookTimeout: 60000
  } }`,
  );
  const { status, error } = spawnSync(
    "pnpm",
    [
      "exec",
      "vitest",
      "run",
      "--config",
      config,
      "--reporter=default",
      "--reporter=json",
      "--outputFile.json=" + output,
    ],
    { stdio: "inherit" },
  );
  if (error) throw error;
  const result = outcome(
    JSON.parse(readFileSync(output, "utf8")),
    expected,
    status,
  );
  console.log("Hidden suites:", result);
  return { passed: 0, failed: 10, missing: 11, invalid: 12 }[result];
}

if (import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = run();
