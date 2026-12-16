import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run } from "cmd-ts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { update } from "../update.js";
import { use } from "../use.js";

const NEW_VERSION = "6.3.0";

vi.mock("@powerhousedao/shared/clis", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  parsePackageVersion: vi.fn(() => Promise.resolve(NEW_VERSION)),
}));

vi.mock("../update-packages.js", () => ({
  updateInstalledPackages: vi.fn(() => Promise.resolve()),
}));

function manifest(powerhouseVersion: string) {
  return {
    name: "legacy62",
    version: "1.0.0",
    private: true,
    type: "module",
    scripts: { build: "ph build" },
    dependencies: {
      "@powerhousedao/reactor-browser": powerhouseVersion,
      "document-model": powerhouseVersion,
      zod: "^3.24.0",
    },
    devDependencies: {
      "@powerhousedao/ph-cli": powerhouseVersion,
      typescript: "^5.9.0",
    },
  };
}

const serialize = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

describe("package.json rewrite", () => {
  let projectDir: string;
  let originalCwd: string;

  beforeEach(() => {
    originalCwd = process.cwd();
    projectDir = mkdtempSync(join(tmpdir(), "ph-cmd-package-json-"));
    writeFileSync(
      join(projectDir, "package.json"),
      serialize(manifest("6.2.3")),
    );
    process.chdir(projectDir);
    vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
  });

  afterEach(() => {
    process.chdir(originalCwd);
    rmSync(projectDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  const readManifest = () =>
    readFileSync(join(projectDir, "package.json"), "utf8");

  it("ph use changes only the Powerhouse dependency versions", async () => {
    await run(use, ["--version", NEW_VERSION, "--skip-install"]);

    expect(readManifest()).toBe(serialize(manifest(NEW_VERSION)));
  });

  it("ph update changes only the Powerhouse dependency versions", async () => {
    await run(update, ["--skip-install"]);

    expect(readManifest()).toBe(serialize(manifest(NEW_VERSION)));
  });
});
