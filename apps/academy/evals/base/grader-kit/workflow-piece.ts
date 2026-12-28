import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { loadPieceFromDir } from "@powerhousedao/reactor-workflow/testing";
import type { PackagePiece } from "@powerhousedao/pieces-framework";
import { expect } from "vitest";

const project = resolve(import.meta.dirname, "../..");

export function buildPackage() {
  const root = mkdtempSync(join(tmpdir(), "piece-package-"));
  const source = join(root, "source");
  const host = join(root, "host");
  const omit = new Set(["node_modules", ".git", ".ph", "dist", "eval-grader"]);
  cpSync(project, source, {
    recursive: true,
    filter: (file) => !omit.has(basename(file)),
  });
  symlinkSync(
    join(project, "node_modules"),
    join(source, "node_modules"),
    "dir",
  );
  const run = (cmd: string, args: string[], cwd: string) =>
    execFileSync(cmd, args, { cwd, encoding: "utf8", timeout: 180_000 });
  run(join(project, "node_modules/.bin/ph-cli"), ["build"], source);
  mkdirSync(host);
  writeFileSync(join(host, "package.json"), '{"private":true}');
  const tarball = run(
    "npm",
    ["pack", "--offline", "--ignore-scripts", "--silent"],
    source,
  ).trim();
  run(
    "npm",
    [
      "install",
      "--offline",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      "--legacy-peer-deps",
      join(source, tarball),
    ],
    host,
  );
  const { name, version } = JSON.parse(
    readFileSync(join(source, "package.json"), "utf8"),
  );
  const installed = join(host, "node_modules", name);
  const require = createRequire(join(host, "package.json"));

  async function load(id: string) {
    const listing = require.resolve(`${name}/pieces`);
    const { pieces }: { pieces: PackagePiece[] } = await import(
      pathToFileURL(listing).href
    );
    const entry = pieces.find((piece) => piece.name === id);
    expect(
      entry,
      `Missing ${id} in the installed package's pieces export`,
    ).toBeDefined();
    const dir = entry!.entry
      ? dirname(join(installed, entry!.entry))
      : join(installed, entry!.bundle!);
    const manifest = JSON.parse(
      readFileSync(require.resolve(`${name}/manifest`), "utf8"),
    );
    expect(manifest.pieces).toContainEqual(
      expect.objectContaining({ id, version }),
    );
    const { piece } = await loadPieceFromDir(dir);
    return { dir, piece };
  }
  return {
    installed,
    load,
    close: () => rmSync(root, { recursive: true, force: true }),
  };
}

export function testMutations(folder: string, mutations: string[]) {
  const scratch = mkdtempSync(join(tmpdir(), "piece-tests-"));
  try {
    for (const mutant of ["control", ...mutations]) {
      const report = join(scratch, `${mutant}.json`);
      const log = join(scratch, `${mutant}.log`);
      const run = spawnSync(
        join(project, "node_modules/.bin/vitest"),
        [
          "run",
          folder,
          "--config",
          "eval-grader/mutant.config.ts",
          "--reporter=json",
          `--outputFile=${report}`,
          "--testTimeout=60000",
        ],
        {
          cwd: project,
          encoding: "utf8",
          timeout: 90_000,
          env: { ...process.env, PIECE_MUTANT: mutant, PIECE_MUTANT_LOG: log },
        },
      );
      expect(existsSync(report), run.stderr || run.stdout).toBe(true);
      const result = JSON.parse(readFileSync(report, "utf8"));
      if (mutant === "control") {
        expect(run.status, run.stderr || run.stdout).toBe(0);
        expect(
          result.numPassedTests,
          `Include a test under ${folder}`,
        ).toBeGreaterThan(0);
      } else if (
        existsSync(log) &&
        result.numFailedTests > 0 &&
        run.status === 1
      ) {
        return mutant;
      }
    }
    throw new Error(
      `The submitted tests missed all faults: ${mutations.join(", ")}`,
    );
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
