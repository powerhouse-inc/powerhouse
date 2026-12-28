import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { outcome } from "../base/grader-kit/hidden.mjs";
import {
  matchesWrite,
  trajectoryEvents,
} from "../base/grader-kit/tool-evidence.ts";
import { isGraded, readTrial } from "../summary.ts";

function report(...states) {
  return {
    success: states.every((status) => status === "passed"),
    numTotalTests: states.length,
    testResults: states.map((status, i) => ({
      name: "suite" + i,
      status,
      assertionResults: [{ title: "behavior", status }],
    })),
  };
}

test("every planned suite must run and pass for credit", () => {
  assert.equal(
    outcome(report("passed", "passed"), ["suite0", "suite1"], 0),
    "passed",
  );
  assert.equal(outcome(report("failed"), ["suite0"], 1), "failed");
  assert.equal(
    outcome(report("passed", "failed"), ["suite0", "suite1"], 1),
    "failed",
  );
  const timeout = report("failed");
  timeout.testResults[0].assertionResults[0].failureMessages = [
    "Error: Test timed out in 60000ms.",
  ];
  for (const [data, names, code] of [
    [timeout, ["suite0"], 1],
    [undefined, ["suite0"], 0],
    [report(), [], 0],
    [report("passed"), ["suite0", "suite1"], 0],
    [report("passed"), ["wrong"], 0],
    [report("passed"), ["suite0"], 1],
    [report("failed"), ["suite0"], 0],
    [report("skipped"), ["suite0"], 0],
    [report("failed", "pending"), ["suite0", "suite1"], 1],
    [{ ...report("passed"), numTotalTests: 0 }, ["suite0"], 0],
  ])
    assert.equal(outcome(data, names, code), "invalid");
});

test("a Switchboard startup timeout cannot establish a behavioral failure", () => {
  const data = report("failed");
  const test = data.testResults[0].assertionResults[0];
  test.failureMessages = [
    "Error: Switchboard exited before it was ready:\n[06:14:51.57] [switchboard] App crashed: KnexTimeoutError: Knex: Timeout acquiring a connection.",
  ];
  assert.equal(outcome(data, ["suite0"], 1), "invalid");
  for (const reason of [
    "[switchboard] App crashed: TypeError: values is not iterable",
    "Expected a response, received Knex: Timeout acquiring a connection.",
  ]) {
    test.failureMessages = [reason];
    assert.equal(outcome(data, ["suite0"], 1), "failed");
  }
});

test("distinguish missing project code from a broken grading environment", () => {
  const data = report("failed");
  const suite = data.testResults[0];
  suite.assertionResults = [];
  data.numTotalTests = 0;
  for (const [message, expected] of [
    ["Cannot find module '../subgraphs/finance/index.js'", "missing"],
    ['Failed to resolve import "/app/project/clients/app.ts"', "missing"],
    ["Cannot find module 'vitest'", "invalid"],
    ["Cannot find module '/app/project/eval-grader/helper.js'", "invalid"],
    ["Cannot find package '/app/project/node_modules/react'", "invalid"],
    ["Failed to start worker", "invalid"],
  ]) {
    suite.message = message;
    assert.equal(outcome(data, ["suite0"], 1), expected);
  }
  suite.message = "Cannot find module '../editors/new/index.js'";
  data.testResults.push({
    name: "suite1",
    assertionResults: [{ status: "pending" }],
  });
  data.numTotalTests++;
  assert.equal(outcome(data, ["suite0", "suite1"], 1), "invalid");
});

const rule = {
  document: "list-1",
  action: "ADD_BOOK",
  inputs: [{ id: "one" }, { id: "two" }],
  create: true,
};
const create = {
  server: "reactor-mcp",
  tool: "createDocument",
  ok: true,
  documentId: "list-1",
};
const write = (id) => ({
  server: "reactor-mcp",
  tool: "addActions",
  ok: true,
  args: {
    documentId: "list-1",
    actions: [{ type: "ADD_BOOK", input: { id } }],
  },
});
const first = write("one");
const last = write("two");

test("require real successful tool calls tied to the final document and every item", () => {
  assert.equal(matchesWrite([create, first, last], rule), true);
  assert.equal(
    matchesWrite([create, first], {
      ...rule,
      inputs: [{ id: "one" }, { id: "one" }],
    }),
    false,
  );
  assert.equal(
    matchesWrite([create, first, first], {
      ...rule,
      inputs: [{ id: "one" }, { id: "one" }],
    }),
    true,
  );
  assert.equal(
    matchesWrite([create, first], {
      ...rule,
      inputs: [{ id: "one", title: "Other book" }],
    }),
    false,
  );
  const combined = {
    ...first,
    args: {
      id: "list-1",
      actions: [...first.args.actions, ...last.args.actions],
    },
  };
  assert.equal(matchesWrite([create, combined], rule), true);
  for (const events of [
    [first, last],
    [create, first],
    [create, first, { ...last, ok: false }],
    [create, first, { ...last, server: "project" }],
    [create, first, { ...last, documentId: "different-list" }],
    [create, first, { ...last, tool: "getDocument" }],
    [{ ...create, documentId: "different-list" }, first, last],
  ])
    assert.equal(matchesWrite(events, rule), false);
  assert.equal(
    matchesWrite([{ ...first, ok: false }, last], {
      ...rule,
      create: false,
      inputs: [{ id: "two" }],
      exact: true,
    }),
    true,
  );
  assert.equal(
    matchesWrite([last], {
      ...rule,
      create: false,
      inputs: [{ id: "two" }],
      exact: true,
    }),
    true,
  );
  assert.equal(
    matchesWrite([first, last], {
      ...rule,
      create: false,
      inputs: [{ id: "two" }],
      exact: true,
    }),
    false,
  );
});

function atif() {
  const all = [create, first, last];
  return {
    steps: [
      {
        tool_calls: all.map((event, i) => ({
          function_name: "mcp__reactor-mcp__" + event.tool,
          tool_call_id: String(i),
          arguments: event.args ?? {},
        })),
      },
      {
        observation: {
          results: all.map((event, i) => ({
            source_call_id: String(i),
            content: JSON.stringify({ documentId: "list-1", success: true }),
          })),
        },
      },
    ],
  };
}

test("Harbor write evidence follows observations by call ID, including rejected actions", () => {
  const trace = atif();
  trace.steps[1].observation.results.reverse();
  assert.equal(matchesWrite(trajectoryEvents(trace), rule), true);
  const record = trace.steps[1].observation.results[0];
  record.content = [{ type: "text", text: record.content }];
  assert.equal(matchesWrite(trajectoryEvents(trace), rule), true);
  record.content = "Tool execution failed";
  assert.equal(matchesWrite(trajectoryEvents(trace), rule), false);
  record.content = '{"documentId":"list-1","success": false}';
  assert.equal(matchesWrite(trajectoryEvents(trace), rule), false);
});

test("a missing trajectory invalidates the grade, a completed non-MCP workaround fails", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "academy-atif-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const sub of ["verifier", "agent"]) mkdirSync(join(dir, sub));
  const save = (file, body) =>
    writeFileSync(join(dir, file), JSON.stringify(body));
  save("result.json", {
    task_name: "mcp-create-documents",
    verifier_result: { rewards: { reward: 1 } },
  });
  save("verifier/pending-tool.json", rule);
  assert.equal(isGraded(readTrial(dir)), false);
  save("agent/trajectory.json", {
    steps: [{ tool_calls: [{ function_name: "Bash" }] }],
  });
  assert.equal(readTrial(dir).reward, 0);
  save("agent/trajectory.json", atif());
  assert.equal(readTrial(dir).reward, 1);
  writeFileSync(
    join(dir, "verifier/test-stdout.txt"),
    "reward 0: invalid grader: no suites\n",
  );
  assert.equal(isGraded(readTrial(dir)), false);
});
