import { prepareFixture } from "./grader-kit/workflow-fixture.js";
import { CORE_PIECE_VERSION } from "@powerhousedao/reactor-workflow";
import { Connection } from "@powerhousedao/workflow/document-models/connection";
import { Workflow } from "@powerhousedao/workflow/document-models/workflow";
import { randomUUID } from "node:crypto";
import { cpSync } from "node:fs";
import { join } from "node:path";
import { afterAll, expect, it, vi } from "vitest";
import { accountingService } from "../testing/accounting-service.js";
import { graphql } from "./grader-kit/graphql.js";
import { workflowHost } from "./grader-kit/workflow-host.js";
import { buildPackage } from "./grader-kit/workflow-piece.js";

const pieceName = "@ledger/piece-accounting";
const company = "Pine and Birch";
const invoices = { "INV-04": 7251, "INV-77": 3968 };
const keys = [randomUUID(), randomUUID()];
let host: Awaited<ReturnType<typeof workflowHost>>;
let service: Awaited<ReturnType<typeof accountingService>>;
let connectionId: string;
let ref: string;

prepareFixture(async () => {
  vi.stubEnv("PH_WORKFLOWS_EGRESS_ALLOW_ADDRESSES", "127.0.0.1");
  const pkg = buildPackage();
  try {
    await pkg.load(pieceName);
    cpSync(join(pkg.installed, "dist/node/pieces"), "dist/node/pieces", {
      recursive: true,
    });
  } finally {
    pkg.close();
  }
  service = await accountingService(company, invoices, keys[0]!);
  host = await workflowHost();
  const actions = Connection.actions;
  connectionId = await host.create("powerhouse/connection", [
    actions.setConnectionName({ name: "Billing" }),
    actions.setConnector({ connectorId: pieceName, authType: "CUSTOM_AUTH" }),
    actions.setConfig({ config: { baseUrl: service.baseUrl } }),
  ]);
  const { workflowRuntime } = await graphql(
    host.url,
    `
      mutation ($id: String!) {
        workflowRuntime {
          createSecret(documentId: $id, value: "not-a-valid-key") {
            ref
          }
        }
      }
    `,
    { id: connectionId },
  );
  ref = workflowRuntime.createSecret.ref;
  await host.apply(connectionId, [
    actions.setSecretRef({ id: "account", name: "apiKey", ref }),
  ]);
}, 300_000);

afterAll(async () => {
  service?.close();
  await host?.close();
  vi.unstubAllEnvs();
}, 60_000);

async function check() {
  const { workflowRuntime } = await graphql(
    host.url,
    `
      mutation ($id: String!) {
        workflowRuntime {
          checkConnection(connectionId: $id) {
            ok
            detail
            accountLabel
          }
        }
      }
    `,
    { id: connectionId },
  );
  return workflowRuntime.checkConnection;
}

async function rotate(value: string) {
  service.rotate(value);
  await graphql(
    host.url,
    `
      mutation ($ref: String!, $value: String!) {
        workflowRuntime {
          rotateSecret(ref: $ref, value: $value) {
            version
          }
        }
      }
    `,
    { ref, value },
  );
}

async function publish(invoiceId: string) {
  const actions = Workflow.actions;
  const id = await host.create("powerhouse/workflow", [
    actions.setWorkflowName({ name: `Reconcile ${invoiceId}` }),
    actions.setTrigger({
      id: "run",
      pieceName: "@powerhousedao/piece-core",
      pieceVersion: CORE_PIECE_VERSION,
      triggerName: "manual",
      config: {},
    }),
    actions.addStep({
      id: "lookup",
      key: "lookup",
      name: "Look up invoice",
      pieceName,
      pieceVersion: "1.0.0",
      actionName: "look-up-invoice",
      connectionId,
      config: { invoiceId },
    }),
    actions.addEdge({ id: "read", from: "run", to: "lookup", port: "next" }),
    actions.publishWorkflow({ publishedAt: new Date().toISOString() }),
    actions.setWorkflowStatus({ status: "ENABLED" }),
  ]);
  return { id, invoiceId, original: (await host.client.get(id)).state.global };
}

it("rejects invalid credentials and labels the verified company in the picker", async () => {
  expect((await check()).ok).toBe(false);
  expect(service.requests).toContainEqual({
    path: "/company",
    key: "not-a-valid-key",
  });
  await rotate(keys[0]!);
  const verified = await check();
  expect(verified, verified.detail).toMatchObject({
    ok: true,
    accountLabel: company,
  });
  const { workflowRuntime } = await graphql(
    host.url,
    "{ workflowRuntime { connections { id status accountLabel } } }",
  );
  expect(workflowRuntime.connections).toContainEqual({
    id: connectionId,
    status: "OK",
    accountLabel: company,
  });
}, 90_000);

it("runs both workflows on each key without republishing or exposing a credential", async () => {
  await rotate(keys[0]!);
  const verified = await check();
  expect(verified.ok, verified.detail).toBe(true);
  const workflows = [];
  for (const invoiceId of Object.keys(invoices))
    workflows.push(await publish(invoiceId));
  for (const [i, key] of keys.entries()) {
    if (i > 0) await rotate(key);
    for (const { id, invoiceId, original } of workflows) {
      const before = service.requests.length;
      const { workflowRuntime } = await graphql(
        host.url,
        `
          mutation ($id: String!) {
            workflowRuntime {
              fire(workflowId: $id) {
                status
                error
                steps {
                  input
                  output
                }
              }
            }
          }
        `,
        { id },
      );
      const result = workflowRuntime.fire;
      expect(result.status, result.error).toBe("SUCCEEDED");
      expect(result.steps[0].output).toEqual({
        invoiceId,
        amountCents: invoices[invoiceId as keyof typeof invoices],
      });
      expect(service.requests.slice(before)).toContainEqual({
        path: `/invoices/${invoiceId}`,
        key,
      });
      const saved = (await host.client.get(id)).state.global;
      expect(saved).toEqual(original);
      const journal = await host.runs(id);
      expect(journal).toHaveLength(i + 1);
      for (const credential of keys) {
        expect(JSON.stringify({ saved, result, journal })).not.toContain(
          credential,
        );
      }
    }
  }
}, 150_000);
