import { randomUUID } from "node:crypto";
import { createFixtureServer } from "./grader-kit/http.js";
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { loadCli } from "@powerhousedao/clint/cli-runner";
import { expect, it, vi } from "vitest";
import { checkProjectHost, PROJECT_ROOT } from "./grader-kit/host-check.js";
import {
  cleanProject,
  installArchive,
  pack,
  runIn,
} from "./grader-kit/host-fixture-package.js";
import { freePort } from "./grader-kit/host-fixture-process.js";

it("boots the installed CLI and forwards a model-requested handoff to milestones", async () => {
  expect((await checkProjectHost("agent", { verb: "build" })).issues).toEqual(
    [],
  );
  const root = cleanProject(PROJECT_ROOT, true);
  const template = (name: string) =>
    join(root, "agents/agent-profiles", name + ".md");
  for (const section of ["Handoff", "Overdue"]) {
    appendFileSync(
      template(section),
      "\nShift reference " + randomUUID() + ".\n",
    );
  }
  runIn(root, "pnpm", ["--config.verify-deps-before-run=false", "build"]);
  runIn(root, "ph-cli", ["run", "agent", "build"]);
  const app = installArchive(pack(root), "@depot/handoff", [
    "@powerhousedao/clint",
  ]);
  const cli = await loadCli(app.root, "@depot/handoff");
  expect(cli.name).toBe("handoff");
  const calls: {
    id: string;
    instructions: string;
    prompt: string;
    helpers: string[];
  }[] = [];
  const visit = randomUUID();
  const request = `Inspect milestones for project ${visit}`;
  const reply = `Lead Mei, review overdue for ${visit}`;
  const model = createFixtureServer(async (req, res) => {
    const data: Buffer[] = [];
    for await (const part of req) data.push(part);
    try {
      calls.push(JSON.parse(Buffer.concat(data).toString()));
    } catch {
      res.writeHead(400).end();
      return;
    }
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify(
        calls.length === 1
          ? { delegate: "milestones", text: request }
          : { text: reply },
      ),
    );
  });
  const port = await freePort();
  await new Promise<void>((resolve) =>
    model.listen(port, "127.0.0.1", resolve),
  );
  vi.stubEnv("HANDOFF_MODEL_URL", `http://127.0.0.1:${port}`);
  try {
    const runtime = await cli.bootstrap({ workdir: app.root });
    const main = await runtime.getAgent();
    expect(main?.id).toBe("handoff");
    let text = "";
    for await (const part of main!.stream(`Handoff for ${visit}`)) {
      if (part.type === "text-delta") text += part.text;
    }
    expect(text).toContain(reply);
    expect(calls.map((call) => call.id)).toEqual(["handoff", "milestones"]);
    expect(calls[0].helpers).toContain("milestones");
    expect(calls[1].prompt).toBe(request);
    const section = (name: string) =>
      readFileSync(template(name), "utf8").trim();
    for (const call of calls) {
      const profile = join(
        app.installed,
        "dist/skills/agent-profiles",
        call.id + ".md",
      );
      const compiled = readFileSync(profile, "utf8").trim();
      expect(compiled).toContain(
        section(call.id === "handoff" ? "Handoff" : "Overdue"),
      );
      expect(call.instructions).toContain(compiled);
    }
    expect(calls[0].instructions).not.toContain(section("Overdue"));
    expect(calls[1].instructions).not.toContain(section("Handoff"));
  } finally {
    vi.unstubAllEnvs();
    model.close();
  }
}, 370_000);
