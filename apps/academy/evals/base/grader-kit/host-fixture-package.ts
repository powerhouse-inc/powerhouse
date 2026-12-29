import { execFileSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { PROJECT_ROOT } from "./host-check.js";
import { temporaryDir } from "./host-fixture-process.js";

export function runIn(
  cwd: string,
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv = {},
) {
  try {
    return execFileSync(command, args, {
      cwd,
      stdio: "pipe",
      encoding: "utf8",
      timeout: 330_000,
      maxBuffer: 8_000_000,
      env: {
        ...process.env,
        PATH: join(PROJECT_ROOT, "node_modules/.bin") + ":" + process.env.PATH,
        CI: "true",
        npm_config_offline: "true",
        pnpm_config_verify_deps_before_run: "false",
        RAYON_NUM_THREADS: "2",
        ...env,
      },
    });
  } catch (error) {
    throw commandError(error);
  }
}

// Only include safe diagnostics. The original error carries unredacted output.
function commandError(error: unknown) {
  const failure = error as Error & {
    stdout?: string;
    stderr?: string;
    status?: number;
    signal?: string;
  };
  const detail = [failure.stdout, failure.stderr]
    .filter(Boolean)
    .join("\n")
    .slice(-3500);
  return new Error(
    [failure.message, detail]
      .join("\n")
      .replace(/#ph-sign-in=\S+/g, "#ph-sign-in=[redacted]"),
    { cause: { status: failure.status, signal: failure.signal } },
  );
}

export function cleanProject(source = PROJECT_ROOT, hoist = false) {
  // A workspace parent keeps npm pack from walking the entire pnpm virtual store.
  const workspace = temporaryDir();
  const root = hoist ? join(workspace, "package") : workspace;
  const excluded = new Set([
    ".git",
    ".ph",
    "dist",
    "node_modules",
    "coverage",
    "eval-grader",
  ]);
  cpSync(source, root, {
    recursive: true,
    verbatimSymlinks: true,
    filter(file) {
      if (file === source) return true;
      return !excluded.has(basename(file)) && !file.endsWith(".tsbuildinfo");
    },
  });
  symlinkSync(
    join(PROJECT_ROOT, "node_modules"),
    join(workspace, "node_modules"),
  );
  return root;
}

export function pack(root: string) {
  const dir = temporaryDir();
  runIn(root, "npm", ["pack", "--offline", "--pack-destination", dir]);
  const files = readdirSync(dir).filter((path) => path.endsWith(".tgz"));
  if (files.length !== 1)
    throw Error("Expected a single local release archive");
  return join(dir, files[0]!);
}

// Match ph build's scratch consumer. Only the named peers come from the image.
export function installArchive(archive: string, name: string, peers: string[]) {
  const root = temporaryDir();
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({ type: "module", private: true }),
  );
  const modules = join(root, "node_modules");
  const installed = join(modules, name);
  mkdirSync(installed, { recursive: true });
  runIn(root, "tar", [
    "-xzf",
    archive,
    "-C",
    installed,
    "--strip-components=1",
  ]);
  for (const peer of peers) {
    const dest = join(modules, peer);
    mkdirSync(dirname(dest), { recursive: true });
    symlinkSync(join(PROJECT_ROOT, "node_modules", peer), dest);
  }
  return { root, installed };
}
