import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { writeAllGeneratedProjectFiles } from "file-builders";
import { createProject } from "./create-project.js";
import type * as Utils from "./utils.js";

const pnpm = vi.hoisted(() => ({ version: "11.5.0" as string | undefined }));
vi.mock("./utils.js", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  currentPnpmVersion: () => pnpm.version,
}));
// No formatter is installed in a test project.
vi.mock("utils", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  runOxfmt: () => Promise.resolve(),
}));

const CALLER = join(".github", "workflows", "vetra-labs-release.yml");
const originalCwd = process.cwd();
let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ph-labs-release-"));
  process.chdir(root);
  pnpm.version = "11.5.0";
});

afterEach(() => {
  process.chdir(originalCwd);
  rmSync(root, { recursive: true, force: true, maxRetries: 10 });
});

describe(
  "ph init writes the Vetra Labs release caller",
  { timeout: 60_000 },
  () => {
    it("calls the shared workflow at v1, dormant until VETRA_LABS_URL, with the update key by name", async () => {
      await createProject({
        name: "fresh",
        packageManager: "pnpm",
        skipInstall: true,
        skipGitInit: true,
      });
      const caller = readFileSync(join(root, "fresh", CALLER), "utf8");
      expect(caller).toContain(
        "uses: powerhouse-inc/vetra-labs-workflows/.github/workflows/release.yml@v1",
      );
      expect(caller).toContain("labs-url: ${{ vars.VETRA_LABS_URL }}");
      expect(caller).toContain(
        "TAURI_SIGNING_PRIVATE_KEY: ${{ secrets.TAURI_SIGNING_PRIVATE_KEY }}",
      );
      expect(caller).not.toContain("secrets: inherit");
      expect(caller).toContain("id-token: write");
      expect(caller).toContain("workflow_dispatch:");
      expect(caller).toContain('pnpm-version: "11.5.0"');
      // The header says what turns it on.
      expect(caller).toContain("VETRA_LABS_URL");
      expect(caller).toContain("ph generate desktop-shell");
    });

    it("names no pnpm version for an npm project, or when pnpm's can't be read", async () => {
      await createProject({
        name: "on-npm",
        packageManager: "npm",
        skipInstall: true,
        skipGitInit: true,
      });
      expect(readFileSync(join(root, "on-npm", CALLER), "utf8")).not.toContain(
        "pnpm-version",
      );
      pnpm.version = undefined;
      // createProject moves into the project it made.
      process.chdir(root);
      await createProject({
        name: "unknown-pnpm",
        packageManager: "pnpm",
        skipInstall: true,
        skipGitInit: true,
      });
      expect(
        readFileSync(join(root, "unknown-pnpm", CALLER), "utf8"),
      ).not.toContain("pnpm-version");
    });

    it("writes it into a project cloned from a template, and keeps a template's own", async () => {
      for (const [source, own] of [
        ["plain", undefined],
        ["owning", "name: ours\n"],
      ] as const) {
        const dir = join(root, `${source}-source`);
        mkdirSync(join(dir, ".github", "workflows"), { recursive: true });
        writeFileSync(
          join(dir, "package.json"),
          JSON.stringify({ name: "template", type: "module" }),
        );
        writeFileSync(join(dir, "powerhouse.config.json"), "{}");
        writeFileSync(join(dir, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
        if (own) writeFileSync(join(dir, CALLER), own);
        process.chdir(root);
        await createProject({
          name: `${source}-clone`,
          packageManager: "pnpm",
          clone: dir,
          skipInstall: true,
          skipGitInit: true,
        });
        const written = readFileSync(
          join(root, `${source}-clone`, CALLER),
          "utf8",
        );
        if (own) expect(written).toBe(own);
        else expect(written).toContain("vetra-labs-workflows");
      }
    });

    it("is not written by the files ph migrate brings back", async () => {
      const dir = join(root, "existing");
      mkdirSync(dir);
      writeFileSync(
        join(dir, "package.json"),
        JSON.stringify({ name: "existing" }),
      );
      writeFileSync(join(dir, "powerhouse.config.json"), "{}");
      process.chdir(dir);
      await writeAllGeneratedProjectFiles(dir);
      expect(existsSync(join(dir, CALLER))).toBe(false);
    });
  },
);

describe("the pnpm a project was made with", () => {
  it("is read from the user agent pnpm sets", async () => {
    const real = await vi.importActual<typeof Utils>("./utils.js");
    expect(
      real.currentPnpmVersion("pnpm/11.5.0 npm/? node/v24.16.0 linux x64"),
    ).toBe("11.5.0");
  });
});
