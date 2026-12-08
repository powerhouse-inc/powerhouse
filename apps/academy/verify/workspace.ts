import { existsSync, globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { REPO_DIR } from "./pages.ts";

let cached: Map<string, string> | undefined;

/** Every package `pnpm-workspace.yaml` lists, by name, with its absolute directory. */
export function workspacePackages(): Map<string, string> {
  if (cached) return cached;
  const { packages } = parse(
    readFileSync(join(REPO_DIR, "pnpm-workspace.yaml"), "utf-8"),
  ) as { packages: string[] };
  const negated = new Set(
    packages.filter((p) => p.startsWith("!")).map((p) => p.slice(1)),
  );
  const dirs = packages
    .filter((p) => !p.startsWith("!"))
    .flatMap((pattern) => globSync(pattern, { cwd: REPO_DIR }))
    .filter(
      (dir) =>
        !negated.has(dir) && existsSync(join(REPO_DIR, dir, "package.json")),
    )
    .sort();
  cached = new Map();
  for (const dir of dirs) {
    const path = join(REPO_DIR, dir);
    const { name } = JSON.parse(
      readFileSync(join(path, "package.json"), "utf-8"),
    ) as { name?: string };
    if (name) cached.set(name, path);
  }
  return cached;
}
