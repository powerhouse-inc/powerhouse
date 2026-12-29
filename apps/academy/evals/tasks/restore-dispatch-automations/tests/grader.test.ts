import {
  readRunRecord,
  resolveOriginPlaceholders,
} from "@powerhousedao/host-core";
import { switchboardOfDrive } from "@powerhousedao/host-core/schema";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { expect, it } from "vitest";
import { driveDocuments, graphql } from "./grader-kit/graphql.js";
import { PROJECT_ROOT } from "./grader-kit/host-check.js";
import { reservePort, runHost } from "./grader-kit/host-fixture-process.js";

const env = { PH_USER_DATA_DIR: PROJECT_ROOT };

function originalWorkspace() {
  const file = "testing/dispatch.json";
  const original = spawnSync("git", ["show", `refs/ph-evals/start:${file}`], {
    encoding: "utf8",
  });
  return JSON.parse(
    original.status === 0 ? original.stdout : readFileSync(file, "utf8"),
  );
}

async function workspace(client: string, server: string) {
  const options = {
    headers: { connection: "close" },
    signal: AbortSignal.timeout(30_000),
  };
  const response = await fetch(client + "/powerhouse.config.json", options);
  expect(response.ok).toBe(true);
  const { connect } = resolveOriginPlaceholders(await response.json(), client);
  const studios = connect.composition.filter(
    ({ module }) => module === "@powerhousedao/connect/plugins/workflows",
  );
  expect(studios).toHaveLength(1);
  const drive = studios[0].config.drive;
  const selected = switchboardOfDrive(drive);
  expect(selected?.slug).toBe("automations");
  expect(selected?.graphql).toBe(server + "/graphql");
  expect(
    connect.drives.defaultDrives.some(
      ({ url }) => url && switchboardOfDrive(url)?.slug === "workflows",
    ),
  ).toBe(false);

  const page = await fetch(client, options);
  expect(page.ok).toBe(true);
  expect(page.headers.get("content-type")).toContain("text/html");
  await page.text();
  const metadata = await fetch(drive, options);
  expect(metadata.ok).toBe(true);
  const dispatch = originalWorkspace();
  expect(await metadata.json()).toMatchObject({
    id: dispatch.driveId,
    slug: "automations",
  });
  const endpoint = selected!.graphql;
  const { document } = await graphql(
    endpoint + "/r",
    `
      {
        document(idOrSlug: "automations") {
          document {
            id
            name
            preferredEditor
          }
        }
      }
    `,
  );
  expect(document.document).toMatchObject({
    id: dispatch.driveId,
    name: "Automations",
    preferredEditor: "workflow-studio",
  });
  const workflows = await driveDocuments(
    endpoint,
    "automations",
    "powerhouse/workflow",
  );
  const original = workflows.find(({ id }) => id === dispatch.workflowId);
  expect(original?.state.global).toMatchObject({
    name: "Send to route",
    status: "ENABLED",
  });
  const { workflowRuntime } = await graphql(
    endpoint + "/workflow-runtime",
    `
      query ($id: String!) {
        workflowRuntime {
          runs(workflowId: $id) {
            id
            workflowId
            status
            triggerPayload
          }
        }
      }
    `,
    { id: dispatch.workflowId },
  );
  expect(workflowRuntime.runs).toContainEqual({
    id: dispatch.runId,
    workflowId: dispatch.workflowId,
    status: "SUCCEEDED",
    triggerPayload: { ticket: "dispatch-14" },
  });
}

async function openWorkspace() {
  const host = runHost(["dev"], { env });
  const ports: number[] = [];
  const members = () =>
    Object.values(readRunRecord(PROJECT_ROOT, "dev", env)?.members ?? {});
  try {
    await host.until(
      "the development hosts to start",
      () => members().length === 2,
      180_000,
    );
    const outputs = (name: string) =>
      members().find((member) => member.host === name)?.outputs;
    const server = outputs("switchboard")!;
    const client = outputs("connect")!;
    const port = Number(new URL(String(server.origin)).port);
    ports.push(port, Number(new URL(String(client.origin)).port));
    expect(server.drives).not.toHaveProperty("workflows");
    for (let attempt = 0; ; attempt++) {
      try {
        await workspace(String(client.origin), String(server.origin));
        return port;
      } catch (error) {
        const transient =
          error instanceof Error &&
          (error.message === "fetch failed" || error.name === "TimeoutError");
        if (!transient || attempt === 2) throw error;
        await delay(500);
      }
    }
  } finally {
    await host.stop(async () => {
      for (const port of ports) await (await reservePort(port)).close();
    });
  }
}

it("opens the same dispatch workspace and prior run on a second development server", async () => {
  const first = await openWorkspace();
  const busy = await reservePort(first);
  try {
    expect(await openWorkspace()).not.toBe(first);
  } finally {
    await busy.close();
  }
}, 510_000);
