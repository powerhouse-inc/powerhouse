import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { buildPnpmLink, runUseLocal } from "./use-local.js";

const root = mkdtempSync(path.join(os.tmpdir(), "use-local-"));
const workspace = (dir: string, name: string) => {
  mkdirSync(path.join(root, dir), { recursive: true });
  writeFileSync(path.join(root, dir, "package.json"), JSON.stringify({ name }));
};
workspace("packages/renown", "@renown/sdk");
workspace("packages/reactor-api", "@powerhousedao/reactor-api");
workspace(
  "packages/analytics-engine/core",
  "@powerhousedao/analytics-engine-core",
);
workspace("clis/ph-cli", "@powerhousedao/ph-cli");

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("buildPnpmLink", () => {
  it("links a package to the directory that declares its name", () => {
    expect(buildPnpmLink("@renown/sdk", root)).toBe(
      `link:${path.join(root, "packages/renown")}`,
    );
    expect(buildPnpmLink("@powerhousedao/reactor-api", root)).toBe(
      `link:${path.join(root, "packages/reactor-api")}`,
    );
    expect(buildPnpmLink("@powerhousedao/analytics-engine-core", root)).toBe(
      `link:${path.join(root, "packages/analytics-engine/core")}`,
    );
    expect(buildPnpmLink("@powerhousedao/ph-cli", root)).toBe(
      `link:${path.join(root, "clis/ph-cli")}`,
    );
  });

  it("falls back to the name when no workspace declares it", () => {
    expect(buildPnpmLink("@powerhousedao/switchboard-gui", root)).toBe(
      `link:${path.join(root, "packages/switchboard-gui")}`,
    );
  });
});

describe("runUseLocal", () => {
  it("changes only the Powerhouse dependency specs in package.json", async () => {
    const project = mkdtempSync(path.join(os.tmpdir(), "use-local-project-"));
    const original = `{
  "name": "@acme/things",
  "version": "1.0.0",
  "author": "Acme <dev@acme.test>",
  "dependencies": {
    "@powerhousedao/reactor-api": "6.3.0",
    "zod": "^4.0.0"
  },
  "devDependencies": {
    "@powerhousedao/ph-cli": "6.3.0"
  },
  "optionalDependencies": {
    "fsevents": "^2.3.3"
  },
  "peerDependencies": {
    "@powerhousedao/reactor-api": "6.3.0"
  }
}
`;
    writeFileSync(path.join(project, "package.json"), original);
    const cwd = process.cwd();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      process.chdir(project);
      await runUseLocal(root, true);
    } finally {
      process.chdir(cwd);
      log.mockRestore();
    }
    expect(readFileSync(path.join(project, "package.json"), "utf8")).toBe(
      original
        .replace(
          '"@powerhousedao/reactor-api": "6.3.0",',
          `"@powerhousedao/reactor-api": ${JSON.stringify(`link:${path.join(root, "packages/reactor-api")}`)},`,
        )
        .replace(
          '"@powerhousedao/ph-cli": "6.3.0"',
          `"@powerhousedao/ph-cli": ${JSON.stringify(`link:${path.join(root, "clis/ph-cli")}`)}`,
        )
        .replace(
          '"@powerhousedao/reactor-api": "6.3.0"\n',
          '"@powerhousedao/reactor-api": "*"\n',
        ),
    );
    rmSync(project, { recursive: true, force: true });
  });
});
