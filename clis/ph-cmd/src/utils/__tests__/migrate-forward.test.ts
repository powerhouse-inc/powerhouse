import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@powerhousedao/shared/clis", async (importOriginal) => {
  const actual: Record<string, unknown> = await importOriginal();
  return { ...actual, getPowerhouseProjectInfo: vi.fn() };
});
vi.mock("cross-spawn", () => ({
  default: { sync: vi.fn(() => ({ status: 0 })) },
}));

import { getPowerhouseProjectInfo } from "@powerhousedao/shared/clis";
import spawn from "cross-spawn";
import { executePhCliCommand } from "../../ph-cli.js";

let project: string;
const argv = process.argv;

function installPhCli(version: string) {
  const dir = join(project, "node_modules", "@powerhousedao", "ph-cli");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ name: "@powerhousedao/ph-cli", version }),
  );
}

function ph(...args: string[]) {
  process.argv = ["node", "ph", ...args];
  return executePhCliCommand(args[0]);
}

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "ph-migrate-forward-"));
  vi.stubEnv("WORKSPACE_VERSION", "6.3.0-dev.22");
  vi.mocked(getPowerhouseProjectInfo).mockResolvedValue({
    projectPath: project,
    localProjectPath: project,
    globalProjectPath: undefined,
    packageManager: "pnpm",
    isGlobal: false,
  });
  vi.mocked(spawn.sync).mockClear();
});

afterEach(() => {
  process.argv = argv;
  vi.unstubAllEnvs();
  rmSync(project, { recursive: true, force: true });
});

describe("ph migrate in a project whose ph-cli predates the options", () => {
  it("stops with the hint and forwards nothing", async () => {
    installPhCli("6.2.3");
    await expect(ph("migrate", "--document-models", "--dry-run")).rejects
      .toThrow(`This project's ph-cli is 6.2.3, which has no --document-models or --dry-run; they arrived in 6.3.
Move the project to 6.3 first, then run the same command again:
  ph migrate dev
  ph migrate --document-models --dry-run`);
    expect(spawn.sync).not.toHaveBeenCalled();
  });

  it("offers a preview for --dry-run alone", async () => {
    installPhCli("6.2.3");
    await expect(ph("migrate", "dev", "--dry-run")).rejects.toThrow(
      "To preview the move to 6.3, run: pnpm dlx @powerhousedao/ph-cli@6.3.0-dev.22 migrate dev --dry-run",
    );
    expect(spawn.sync).not.toHaveBeenCalled();
  });

  it("forwards --help to show the project's own help", async () => {
    installPhCli("6.2.3");
    await ph("migrate", "--dry-run", "--help");
    expect(spawn.sync).toHaveBeenCalledOnce();
  });

  it("forwards the options 6.2 takes", async () => {
    installPhCli("6.2.3");
    await ph("migrate", "dev");
    expect(spawn.sync).toHaveBeenCalledOnce();
    expect(vi.mocked(spawn.sync).mock.calls[0][1]).toEqual([
      "exec",
      "ph-cli",
      "migrate",
      "dev",
    ]);
  });
});

describe("ph migrate forwards as before", () => {
  it("in a 6.3 project", async () => {
    installPhCli("6.3.0-dev.22");
    await ph("migrate", "--document-models", "--subgraphs", "--dry-run");
    expect(spawn.sync).toHaveBeenCalledOnce();
    expect(vi.mocked(spawn.sync).mock.calls[0][1]).toEqual([
      "exec",
      "ph-cli",
      "migrate",
      "--document-models",
      "--subgraphs",
      "--dry-run",
    ]);
  });

  it("for other commands, whatever their options", async () => {
    installPhCli("6.2.3");
    await ph("generate", "--dry-run");
    expect(spawn.sync).toHaveBeenCalledOnce();
  });

  it("without reading a ph-cli from a folder above the project", async () => {
    installPhCli("6.2.3");
    const member = join(project, "packages", "app");
    mkdirSync(member, { recursive: true });
    vi.mocked(getPowerhouseProjectInfo).mockResolvedValue({
      projectPath: member,
      localProjectPath: member,
      globalProjectPath: undefined,
      packageManager: "pnpm",
      isGlobal: false,
    });
    await ph("migrate", "--subgraphs");
    expect(spawn.sync).toHaveBeenCalledOnce();
  });

  it("when the project's ph-cli version can't be read", async () => {
    await ph("migrate", "--document-models");
    expect(spawn.sync).toHaveBeenCalledOnce();
  });

  it.each(["null", "not json", '{"version":123}', '{"version":"workspace:*"}'])(
    "when the project's ph-cli package.json is %s",
    async (content) => {
      installPhCli("6.2.3");
      writeFileSync(
        join(project, "node_modules/@powerhousedao/ph-cli/package.json"),
        content,
      );
      await ph("migrate", "--document-models");
      expect(spawn.sync).toHaveBeenCalledOnce();
    },
  );
});
