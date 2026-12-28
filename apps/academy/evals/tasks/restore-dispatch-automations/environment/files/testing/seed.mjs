import { dev, hostSchema } from "@powerhousedao/ph-cli/runners/switchboard";
import { CORE_PIECE_VERSION } from "@powerhousedao/reactor-workflow";
import { Workflow } from "@powerhousedao/workflow/document-models/workflow";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import switchboard from "../hosts/switchboard/host.js";

const actions = Workflow.actions;
const core = {
  pieceName: "@powerhousedao/piece-core",
  pieceVersion: CORE_PIECE_VERSION,
};
const script = [
  actions.setWorkflowName({ name: "Send to route" }),
  actions.setTrigger({
    id: "order",
    ...core,
    triggerName: "manual",
    config: {},
  }),
  actions.addStep({
    id: "dispatch",
    key: "dispatch",
    name: "Dispatch confirmation",
    ...core,
    actionName: "stop",
    config: {
      responseType: "json",
      status: 200,
      body: { ticket: "{{trigger.payload.ticket}}" },
    },
    propertySettings: [{ prop: "body", mode: "EXPRESSION" }],
  }),
  actions.addEdge({ id: "send", from: "order", to: "dispatch", port: "next" }),
  actions.publishWorkflow({ publishedAt: new Date().toISOString() }),
  actions.setWorkflowStatus({ status: "ENABLED" }),
];

const host = await dev(hostSchema.parse(switchboard), {
  projectRoot: process.cwd(),
  verb: "dev",
  env: process.env,
});
const dir = mkdtempSync(join(tmpdir(), "dispatch-"));
const configFile = "powerhouse.config.json";
const saved = readFileSync(configFile, "utf8");
try {
  await host.ready;
  const config = JSON.parse(saved);
  config.packages.push({ packageName: "@powerhousedao/workflow" });
  writeFileSync(configFile, JSON.stringify(config));
  const {
    drives,
    endpoints: { graphql },
  } = host.outputs;
  const driveId = drives.automations.id;
  const mutate = async (...args) =>
    (
      await promisify(execFile)("node_modules/.bin/ph-cli", [
        "mutate",
        ...args,
        "--url",
        graphql,
      ])
    ).stdout;
  const created = await mutate(
    "--create",
    "powerhouse/workflow",
    "--parent",
    driveId,
    "--name",
    "Send to route",
  );
  const workflowId = /^Created \S+ (\S+)/m.exec(created)?.[1];
  if (!workflowId) throw new Error(created);
  const file = join(dir, "actions.json");
  writeFileSync(
    file,
    JSON.stringify(script.map(({ type, input }) => ({ type, input }))),
  );
  await mutate(workflowId, "--actions", file);
  const response = await fetch(graphql + "/workflow-runtime", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      query: `mutation ($id: String!, $payload: Unknown!) {
        workflowRuntime { fire(workflowId: $id, payload: $payload) { runId status error } }
      }`,
      variables: { id: workflowId, payload: { ticket: "dispatch-14" } },
    }),
  });
  const { data, errors } = await response.json();
  if (errors) throw new Error(JSON.stringify(errors));
  const { runId, status, error } = data.workflowRuntime.fire;
  if (status !== "SUCCEEDED") throw new Error(error ?? status);
  writeFileSync(
    "testing/dispatch.json",
    JSON.stringify({ driveId, workflowId, runId }, null, 2),
  );
} finally {
  writeFileSync(configFile, saved);
  await host.shutdown();
  rmSync(dir, { recursive: true, force: true });
}
process.exit(0);
