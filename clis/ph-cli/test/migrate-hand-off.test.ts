import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@powerhousedao/shared/clis", async (importOriginal) => {
  const actual: Record<string, unknown> = await importOriginal();
  return {
    ...actual,
    fetchPackageVersionFromNpmRegistry: vi.fn(),
    spawnAsync: vi.fn(() => Promise.resolve("{}")),
  };
});
vi.mock("node:child_process", async (importOriginal) => {
  const actual: Record<string, unknown> = await importOriginal();
  return { ...actual, execSync: vi.fn() };
});
vi.mock("package-manager-detector", async (importOriginal) => {
  const actual: Record<string, unknown> = await importOriginal();
  return { ...actual, detect: vi.fn(() => Promise.resolve({ agent: "pnpm" })) };
});
vi.mock("../src/utils.js", async (importOriginal) => {
  const actual: Record<string, unknown> = await importOriginal();
  return { ...actual, findNodeProjectRoot: vi.fn() };
});

import { fetchPackageVersionFromNpmRegistry } from "@powerhousedao/shared/clis";
import { execSync } from "node:child_process";
import { startMigrate } from "../src/services/migrate.js";
import type { MigrateArgs } from "../src/types.js";
import { findNodeProjectRoot } from "../src/utils.js";

let project: string;
let log: string[];

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "ph-migrate-hand-off-"));
  writeFileSync(
    join(project, "package.json"),
    JSON.stringify({ devDependencies: { "@powerhousedao/ph-cli": "6.2.3" } }),
  );
  vi.mocked(findNodeProjectRoot).mockReturnValue(project);
  vi.mocked(execSync).mockReset();
  log = [];
  vi.spyOn(console, "log").mockImplementation((line: string) => {
    log.push(line);
  });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(project, { recursive: true, force: true });
});

function migrate(args: Partial<MigrateArgs>) {
  return startMigrate(args as MigrateArgs);
}

function resolvesTo(version: string) {
  vi.mocked(fetchPackageVersionFromNpmRegistry).mockResolvedValue(version);
}

describe("ph-cli migrate handing off to another ph-cli", () => {
  it("stops before handing --dry-run to a ph-cli without it", async () => {
    resolvesTo("6.2.3");
    await expect(migrate({ dryRun: true })).rejects.toThrow(
      "ph-cli 6.2.3 has no --dry-run; it arrived in 6.3. Nothing was run.",
    );
    expect(execSync).not.toHaveBeenCalled();
    expect(log).toContain(
      '"latest" is 6.2.3, the version this project is already on.',
    );
  });

  it("stops for an explicit older version too, without the inferred-tag line", async () => {
    resolvesTo("6.2.3");
    await expect(
      migrate({ versionPositional: "6.2.3", dryRun: true }),
    ).rejects.toThrow("Nothing was run.");
    expect(execSync).not.toHaveBeenCalled();
    expect(log.join("\n")).not.toContain("already on");
  });

  it("re-runs the project's own version when inferred, and says it upgrades nothing", async () => {
    resolvesTo("6.2.3");
    await migrate({});
    expect(execSync).toHaveBeenCalledOnce();
    expect(vi.mocked(execSync).mock.calls[0][0]).toContain(
      "@powerhousedao/ph-cli@6.2.3 migrate --version 6.2.3",
    );
    expect(log.join("\n")).toContain(
      "this re-runs 6.2.3's migrate and upgrades nothing",
    );
  });

  it("says nothing when the inferred tag resolves to another release", async () => {
    resolvesTo("6.2.4");
    await migrate({});
    expect(execSync).toHaveBeenCalledOnce();
    expect(log.join("\n")).not.toContain("already on");
  });

  it("says nothing when the project is on a newer release than this ph-cli", async () => {
    writeFileSync(
      join(project, "package.json"),
      JSON.stringify({
        devDependencies: { "@powerhousedao/ph-cli": "99.0.0" },
      }),
    );
    resolvesTo("99.0.0");
    await migrate({});
    expect(execSync).toHaveBeenCalledOnce();
    expect(log.join("\n")).not.toContain("already on");
  });

  it("hands --dry-run to a newer ph-cli as before", async () => {
    resolvesTo("99.0.0");
    await migrate({ versionPositional: "latest", dryRun: true });
    expect(execSync).toHaveBeenCalledOnce();
    expect(vi.mocked(execSync).mock.calls[0][0]).toMatch(
      /@powerhousedao\/ph-cli@99\.0\.0 migrate --version 99\.0\.0 --dry-run$/,
    );
    expect(log.join("\n")).not.toContain("already on");
  });
});
