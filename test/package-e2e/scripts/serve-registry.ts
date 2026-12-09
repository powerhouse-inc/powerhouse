// Starts the local registry, publishes the workspace packages to it under the
// `dev` tag, and keeps it up until SIGINT or SIGTERM. apps/academy/evals/run.ts
// spawns it with this package as cwd, because the Academy can't import
// @powerhousedao/e2e-utils. It prints one line, `READY <digest>`, once the
// registry serves the packages; the digest changes when a tarball does.
import type { ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  publishWorkspacePackages,
  REGISTRY_URL,
  startRegistry,
  stopRegistry,
  WORKSPACE_PUBLISH_PACKAGES,
} from "@powerhousedao/e2e-utils";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WORKSPACE_ROOT = path.resolve(ROOT, "../..");

let registry: ChildProcess | undefined;

function shutdown(code: number): never {
  if (registry) stopRegistry(registry);
  process.exit(code);
}

async function digest(): Promise<string> {
  const shasums = await Promise.all(
    WORKSPACE_PUBLISH_PACKAGES.map(async (name) => {
      const res = await fetch(`${REGISTRY_URL}/${encodeURIComponent(name)}`, {
        headers: { Accept: "application/json" },
      });
      if (!res.ok) return `${name}:missing`;
      const manifest = (await res.json()) as {
        "dist-tags"?: Record<string, string>;
        versions?: Record<string, { dist?: { shasum?: string } }>;
      };
      const version = manifest["dist-tags"]?.dev ?? "";
      return manifest.versions?.[version]?.dist?.shasum ?? `${name}:unknown`;
    }),
  );
  return createHash("sha256")
    .update(shasums.join("\n"))
    .digest("hex")
    .slice(0, 16);
}

process.on("SIGINT", () => shutdown(130));
process.on("SIGTERM", () => shutdown(143));

try {
  registry = await startRegistry(
    path.join(ROOT, ".registry-storage"),
    path.join(ROOT, ".registry-cdn-cache"),
    { localPackages: WORKSPACE_PUBLISH_PACKAGES.join(",") },
  );
  registry.on("exit", (code) => {
    console.error(`[serve-registry] the registry exited with code ${code}`);
    process.exit(1);
  });
  await publishWorkspacePackages({ workspaceRoot: WORKSPACE_ROOT });
} catch (error) {
  console.error(error);
  shutdown(1);
}

// publishWorkspacePackages leaves signal handlers that exit without stopping
// the registry, so put ours back alone.
process.removeAllListeners("SIGINT");
process.removeAllListeners("SIGTERM");
process.on("SIGINT", () => shutdown(130));
process.on("SIGTERM", () => shutdown(143));

console.log(`READY ${await digest()}`);
setInterval(() => {}, 1 << 30);
