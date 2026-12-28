import { startSwitchboard } from "@powerhousedao/switchboard/server";
import {
  Connection,
  REACTOR_CONNECTOR_ID,
} from "@powerhousedao/workflow/document-models/connection";
import type { Action } from "document-model";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { graphql } from "./graphql.js";

export const runFields = `id workflowId workflowName triggerKind triggerPayload status error
  steps { stepKey pieceName blockName input output status error }`;

export type WorkflowRun = {
  id: string;
  workflowId: string;
  workflowName: string;
  triggerKind: string;
  triggerPayload: unknown;
  status: string;
  error: string | null;
  steps: {
    stepKey: string;
    pieceName: string;
    blockName: string;
    input: unknown;
    output: unknown;
    status: string;
    error: string | null;
  }[];
};

// The worker loads its action registry before dev-mode source discovery.
// Supply the same self-contained fixture models to both processes. Otherwise
// raw actions work but the documented actionType/input form cannot run.
export function workflowModelPackages(...names: string[]) {
  const modelsOnly = names.map((name) => {
    const dir = join(import.meta.dirname, "workflow-models", name);
    const dist = join(dir, "dist/document-models");
    mkdirSync(dist, { recursive: true });
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({
        name: "@fixture/" + name,
        type: "module",
        exports: { "./document-models": "./dist/document-models/index.js" },
      }),
    );
    const source = readFileSync(
      join("document-models", name, "index.ts"),
      "utf8",
    );
    writeFileSync(join(dist, "index.js"), stripTypeScriptTypes(source));
    return dir;
  });
  return { modelsOnly };
}

export async function workflowHost(...models: string[]) {
  const root = mkdtempSync(join(tmpdir(), "workflow-host-"));
  const server = await startSwitchboard(
    {
      server: { port: 0, dev: true },
      storage: { inMemory: true, userDataDir: root },
      packages: workflowModelPackages(...models),
      identity: { keypairPath: join(root, "identity.json") },
      features: { workflows: true, mcp: false },
      auth: { credentialRefreshMs: 0 },
    },
    { signalHandlers: false },
  );
  const origin = `http://localhost:${server.port}`;
  const url = `${origin}/graphql/workflow-runtime`;
  const client = server.reactor;

  async function close() {
    await server.shutdown();
    rmSync(root, { recursive: true, force: true });
  }

  try {
    for (let attempt = 0; ; attempt++) {
      if ((await fetch(`${origin}/ready`)).ok) break;
      if (attempt === 300) throw new Error("Switchboard never became ready");
      await delay(100);
    }
    await graphql(url, "{ workflowRuntime { health } }");
  } catch (error) {
    await close();
    throw error;
  }

  async function apply(id: string, actions: Action[]) {
    const handle = await client.write.execute(id, "main", actions);
    return handle.document();
  }

  async function create(type: string, actions: Action[] = []) {
    const handle = await client.write.createEmpty(type);
    const { header } = await handle.document();
    if (actions.length) await apply(header.id, actions);
    return header.id;
  }

  function localConnection() {
    return create("powerhouse/connection", [
      Connection.actions.setConnectionName({ name: "Local documents" }),
      Connection.actions.setConnector({
        connectorId: REACTOR_CONNECTOR_ID,
        authType: "REACTOR",
      }),
    ]);
  }

  async function runs(id: string): Promise<WorkflowRun[]> {
    const { workflowRuntime } = await graphql(
      url,
      `query ($id: String!) { workflowRuntime { runs(workflowId: $id) { ${runFields} } } }`,
      { id },
    );
    return workflowRuntime.runs;
  }

  return {
    origin,
    url,
    server,
    client,
    create,
    apply,
    localConnection,
    runs,
    close,
  };
}

export async function reviewEndpoint(url: string, id: string): Promise<string> {
  for (let attempt = 0; attempt < 80; attempt++) {
    const { workflowRuntime } = await graphql(
      url,
      `
        query ($id: String!) {
          workflowRuntime {
            webhookEndpoint(workflowId: $id) {
              url
              armed
            }
          }
        }
      `,
      { id },
    );
    const hook = workflowRuntime.webhookEndpoint;
    if (hook?.armed) return hook.url;
    await delay(100);
  }
  throw new Error("The workflow never armed its review webhook");
}
