import {
  AGENTS_BEGIN_MARKER,
  AGENTS_END_MARKER,
  agentsMdBlock,
} from "@powerhousedao/codegen/file-builders";
import { startRun } from "@powerhousedao/ph-run/start-run";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runVetraHost } from "../src/services/run/vetra-host.js";
import { startVetra } from "../src/services/vetra.js";
import type { VetraArgs } from "../src/types.js";
import { refreshAgentsMd } from "../src/utils/agents-md.js";
import { writeVetraRuntime } from "../src/utils/vetra-runtime.js";

vi.mock("@powerhousedao/ph-run/start-run", () => ({ startRun: vi.fn() }));

const PROJECT_NAME = "agents-md-refresh-test";
const NOTES = "\n\n## Project notes\n\nDeploy with `make ship`.\n";
const OLD_AGENTS_MD = `${AGENTS_BEGIN_MARKER}\nRead the skill before you start.\n${AGENTS_END_MARKER}${NOTES}`;
const UPDATED =
  "Updated the Powerhouse block in AGENTS.md to match the installed ph-cli.";

const temporary: string[] = [];

afterEach(() => {
  for (const dir of temporary.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
  vi.mocked(startRun).mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function makeProject(config?: object) {
  const dir = mkdtempSync(join(tmpdir(), "ph-agents-md-refresh-"));
  temporary.push(dir);
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ name: PROJECT_NAME }),
  );
  writeFileSync(join(dir, "AGENTS.md"), OLD_AGENTS_MD);
  if (config) {
    writeFileSync(join(dir, "powerhouse.config.json"), JSON.stringify(config));
  }
  return dir;
}

const agentsMd = (dir: string) => readFileSync(join(dir, "AGENTS.md"), "utf-8");

const silence = () => ({
  log: vi.spyOn(console, "log").mockImplementation(() => {}),
  warn: vi.spyOn(console, "warn").mockImplementation(() => {}),
});

describe("refreshAgentsMd", () => {
  it("rewrites the block, keeps the notes and says so once", async () => {
    const dir = makeProject({ agentsMd: { autoUpdate: true } });
    const { log } = silence();

    await refreshAgentsMd(dir);
    await refreshAgentsMd(dir);

    expect(agentsMd(dir)).toBe(`${agentsMdBlock()}${NOTES}`);
    expect(log.mock.calls).toEqual([[UPDATED]]);
  });

  it("leaves the block when agentsMd.autoUpdate is false", async () => {
    const dir = makeProject({ agentsMd: { autoUpdate: false } });
    const { log } = silence();

    await refreshAgentsMd(dir);

    expect(agentsMd(dir)).toBe(OLD_AGENTS_MD);
    expect(log).not.toHaveBeenCalled();
  });

  it("warns and carries on when AGENTS.md can't be read", async () => {
    const dir = makeProject();
    rmSync(join(dir, "AGENTS.md"));
    mkdirSync(join(dir, "AGENTS.md"));
    const { warn } = silence();

    await expect(refreshAgentsMd(dir)).resolves.toBeUndefined();

    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0][0])).toContain(
      "Could not update the Powerhouse block in AGENTS.md",
    );
  });
});

describe("the dev commands refresh the block as they start", () => {
  /** AGENTS.md as startRun found it. */
  function agentsMdAtStart(dir: string) {
    const seen: string[] = [];
    vi.mocked(startRun).mockImplementation(() => {
      seen.push(agentsMd(dir));
      return Promise.resolve({ started: [] });
    });
    return seen;
  }

  it("ph run vetra, before it starts the stack", async () => {
    const dir = makeProject();
    const seen = agentsMdAtStart(dir);
    const { log } = silence();

    await runVetraHost({ host: "vetra", projectRoot: dir });

    expect(seen).toEqual([`${agentsMdBlock()}${NOTES}`]);
    expect(log).toHaveBeenCalledWith(UPDATED);
  });

  it("not ph run vetra build, which starts nothing", async () => {
    const dir = makeProject();
    agentsMdAtStart(dir);

    await runVetraHost({ host: "vetra", verb: "build", projectRoot: dir });

    expect(startRun).toHaveBeenCalledOnce();
    expect(agentsMd(dir)).toBe(OLD_AGENTS_MD);
  });

  it("ph run vetra still starts when the refresh fails", async () => {
    const dir = makeProject();
    rmSync(join(dir, "AGENTS.md"));
    mkdirSync(join(dir, "AGENTS.md"));
    const { warn } = silence();
    vi.mocked(startRun).mockResolvedValue({ started: [] });

    await runVetraHost({ host: "vetra", projectRoot: dir });

    expect(startRun).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0][0])).toContain(
      "Could not update the Powerhouse block in AGENTS.md",
    );
  });

  it("ph vetra, even when this project's Vetra is already running", async () => {
    const dir = makeProject();
    // Alive, and not this process: another Vetra of this project.
    writeVetraRuntime(dir, {
      pid: process.ppid,
      projectName: PROJECT_NAME,
      switchboardPort: 41837,
      connectPort: 32837,
      mcpUrl: "http://localhost:41837/mcp",
      startedAt: "2026-09-01T10:22:03.000Z",
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
    vi.spyOn(process, "cwd").mockReturnValue(dir);
    const { log } = silence();

    await startVetra({} as VetraArgs);

    expect(agentsMd(dir)).toBe(`${agentsMdBlock()}${NOTES}`);
    expect(log).toHaveBeenCalledWith(UPDATED);
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining("Vetra is already running for this project."),
    );
  });
});
