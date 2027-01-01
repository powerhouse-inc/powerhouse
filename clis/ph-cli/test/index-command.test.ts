import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { it, expect } from "vitest";
import {
  parseDefinitionCheckReport,
  parseDefinitionInspectionReport,
  parseIndexManifest,
} from "document-model/tooling";
import {
  indexProject,
  modelFile,
  task,
  publishTasks,
} from "./index-project.js";

function cli(made: ReturnType<typeof indexProject>, args: string[], code = 0) {
  const run = spawnSync(
    process.execPath,
    [
      "--import",
      import.meta.resolve("tsx"),
      join(import.meta.dirname, "../src/cli.ts"),
      ...args,
    ],
    {
      cwd: made.root,
      encoding: "utf8",
      timeout: 150_000,
      env: {
        ...process.env,
        PH_NO_TELEMETRY: "1",
        PH_INDEX_RELEASE_HISTORY: made.authority,
        PH_INDEX_RELEASE_LINE: "default",
      },
    },
  );
  expect(
    run.status,
    [args.join(" "), run.stdout, run.stderr, run.error?.message].join("\n"),
  ).toBe(code);
  return run;
}

it("compares the real ph model reports, release build and data-only prepack decision", () => {
  const made = indexProject();
  try {
    publishTasks(made);
    // Hoist dependency links like a workspace install. On Windows npm pack
    // follows package junctions under the package root through the monorepo.
    // Keep the local tool shims where the build invokes them.
    const modules = join(made.root, "node_modules");
    const hoisted = join(made.root, "..", "node_modules");
    mkdirSync(hoisted);
    for (const name of readdirSync(modules)) {
      if (name !== ".bin") renameSync(join(modules, name), join(hoisted, name));
    }
    made.write(
      modelFile,
      `console.log("fixture-authored-log");\n${made.read(modelFile)}`,
    );
    const inspected = cli(made, [
      "model",
      "inspect",
      "--json",
      "--against",
      "absence.json",
    ]);
    expect(inspected.stdout.trimEnd().split("\n")).toHaveLength(1);
    expect(inspected.stderr).toContain("fixture-authored-log");
    const inventory = parseDefinitionInspectionReport(
      JSON.parse(inspected.stdout),
    );
    const check = cli(made, [
      "model",
      "check",
      "--release",
      "--json",
      "--against",
      "absence.json",
    ]);
    expect(check.stdout.trimEnd().split("\n")).toHaveLength(1);
    const checked = parseDefinitionCheckReport(JSON.parse(check.stdout));
    expect(checked.status).toBe("ok");
    expect(checked.profile).toBe("release");
    const digest = checked.definitions.find(
      (d) => d.kind === "package",
    )?.digest;
    expect(digest).toBe(inventory.catalogDigest);
    expect(existsSync(join(made.root, "dist"))).toBe(false);
    cli(made, ["build", "--release", "--against", "absence.json"]);
    expect(
      parseIndexManifest(JSON.parse(made.read("dist/index-manifest.json")))
        .catalogDigest,
    ).toBe(digest);
    const approved = cli(made, ["model", "check", "--prepack", "--json"]);
    expect(JSON.parse(approved.stdout)).toEqual({
      decision: "approved",
      reasons: [],
    });
    expect(approved.stderr).not.toContain("fixture-authored-log");
    made.write(
      modelFile,
      `throw new Error("unexpected prepack module load");\n${task}`,
    );
    const stale = cli(made, ["model", "check", "--prepack", "--json"], 1);
    expect(JSON.parse(stale.stdout)).toMatchObject({ decision: "stale" });
    expect(stale.stderr).not.toContain("unexpected prepack module load");
  } finally {
    made.dispose();
  }
}, 300_000);
