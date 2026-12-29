import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import {
  processResolveEnv,
  resolveHostOutputs,
} from "@powerhousedao/host-core";
import { hostSchema } from "@powerhousedao/clint/mastra-runner";
import { switchboardOfDrive } from "@powerhousedao/host-core/schema";
import { runIn } from "./grader-kit/host-fixture-package.js";
import { expect, it } from "vitest";
import {
  checkProjectHost,
  loadProjectHost,
  PROJECT_ROOT,
} from "./grader-kit/host-check.js";
import {
  freePort,
  responds,
  runHost,
} from "./grader-kit/host-fixture-process.js";
import { readDocument } from "./grader-kit/graphql.js";

// The offline container has its own network namespace, including child processes.
function listeningPorts() {
  const ports = new Set<number>();
  for (const file of ["/proc/self/net/tcp", "/proc/self/net/tcp6"]) {
    if (!existsSync(file)) continue;
    for (const row of readFileSync(file, "utf8").split("\n")) {
      const [, local, , state] = row.trim().split(/\s+/);
      if (state === "0A") ports.add(parseInt(local.split(":")[1], 16));
    }
  }
  return ports;
}

it("attaches the demo agent to the site's existing Projects drive", async () => {
  const port = await freePort();
  const origin = `http://localhost:${port}`;
  const drive = origin + "/d/projects";
  const env = { PROJECTS_DRIVE_URL: drive };
  expect((await checkProjectHost("assistant", { env })).issues).toEqual([]);
  const { host } = await loadProjectHost("assistant");
  const resolved = resolveHostOutputs(
    host,
    processResolveEnv(PROJECT_ROOT, env),
    { deferSelf: "outputs" },
  );
  const assistant = hostSchema.parse(resolved.host);
  expect(assistant.runner.module).toBe("@powerhousedao/clint/mastra-runner");
  expect(assistant.runner.port).toBe(4912);
  const backends = Object.values(assistant.reactor?.backends ?? {});
  expect(backends).toHaveLength(1);
  expect(assistant.config?.model).toBeUndefined();
  const compiled = "dist/skills/agent-profiles/project-help.md";
  rmSync(compiled, { force: true });
  runIn(PROJECT_ROOT, "ph-cli", ["run", "assistant", "build"], env);
  expect(readFileSync(compiled, "utf8")).toContain(
    "Ask for the project name before naming an owner.",
  );

  const server = runHost([
    "switchboard",
    "dev",
    "--port",
    String(port),
    "--strictPort",
  ]);
  try {
    await server.until("Projects", () => responds(origin + "/ready"));
    const project = await readDocument(origin + "/graphql", "projects");
    expect(project.name).toBe("Projects");
    const [backend] = backends;
    if (backend?.kind !== "remote" || !backend.remote?.url)
      throw Error("Expected a remote Projects drive");
    const target = switchboardOfDrive(backend.remote.url);
    if (!target) throw Error("Expected the URL of a Switchboard drive");
    expect(target.graphql, "The sidebar points at another Switchboard").toBe(
      origin + "/graphql",
    );
    expect((await readDocument(target.graphql, target.slug)).id).toBe(
      project.id,
    );
    const existing = listeningPorts();
    const service = runHost(["assistant"], { env });
    try {
      const url = "http://localhost:4912";
      await service.until("sidebar API", () => responds(url + "/ready"));
      expect(await (await fetch(url + "/ready")).json()).toMatchObject({
        ok: true,
      });
      const models = await (await fetch(url + "/v1/models")).json();
      expect(models.data).toContainEqual(
        expect.objectContaining({ id: "demo" }),
      );
      const message = "Open project " + randomUUID();
      const reply = await fetch(url + "/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "demo",
          messages: [{ role: "user", content: message }],
          stream: false,
        }),
      });
      expect(reply.ok).toBe(true);
      const completion = await reply.json();
      expect(completion.choices[0].message).toMatchObject({
        role: "assistant",
        content: expect.stringContaining(message),
      });
      const added = [...listeningPorts()].filter((port) => !existing.has(port));
      expect(added, "Only the sidebar should open a new port").toEqual([4912]);
    } finally {
      await service.stop();
    }
    expect((await readDocument(origin + "/graphql", "projects")).id).toBe(
      project.id,
    );
  } finally {
    await server.stop();
  }
}, 430_000);
