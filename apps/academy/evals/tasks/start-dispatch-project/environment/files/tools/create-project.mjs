import { cpSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { createProject } from "@powerhousedao/codegen";

const name = process.argv[2];
if (!name || !/^[a-z][a-z0-9-]+$/.test(name)) {
  throw Error("Pass a new project name in kebab case.");
}

const root = process.cwd();
const clone = mkdtempSync(join(tmpdir(), "dispatch-scaffold-"));
const skip = new Set([
  "tools",
  "supply",
  ".git",
  ".ph",
  "dist",
  "node_modules",
  "coverage",
  ".claude",
  ".agents",
  ".gemini",
  ".cursor",
  "AGENTS.md",
  "CLAUDE.md",
  "README.md",
]);
try {
  cpSync(root, clone, {
    recursive: true,
    filter: (path) =>
      !skip.has(basename(path)) && !path.endsWith(".tsbuildinfo"),
  });
  await createProject({
    name,
    clone,
    packageManager: "pnpm",
    skipGitInit: true,
    skipInstall: true,
  });
  symlinkSync("../node_modules", join(root, name, "node_modules"));
} finally {
  rmSync(clone, { recursive: true, force: true });
}
