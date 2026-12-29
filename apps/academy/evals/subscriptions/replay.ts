import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { docker } from "./process.ts";

// BuildKit can replace an OCI index solely to attach fresh provenance. Only
// accept another index with the same platform manifest and configuration.
// A task's log can contain older builds of a different starter.
export function equivalentIndexes(log: string, image: string) {
  const hashes = (build: string, field: string) =>
    new Set(
      [
        ...build.matchAll(
          new RegExp(
            "^#\\d+ exporting " + field + " (sha256:[a-f0-9]{64})(?: |$)",
            "gm",
          ),
        ),
      ].map((match) => match[1]!),
    );
  const identities = new Map<string, string | null>();
  for (const build of log.split(/^#0 building with /m)) {
    const manifests = hashes(build, "manifest");
    const configs = hashes(build, "config");
    const identity =
      manifests.size === 1 && configs.size === 1
        ? [...manifests, ...configs].join("/")
        : null;
    for (const index of hashes(build, "manifest list")) {
      // Ambiguous or incomplete evidence disqualifies this index.
      const conflict =
        identities.has(index) && identities.get(index) !== identity;
      identities.set(index, conflict ? null : identity);
    }
  }
  const expected = identities.get(image);
  if (!expected) return [];
  return [...identities.keys()].filter(
    (id) => id !== image && identities.get(id) === expected,
  );
}

export async function replayImage(out: string, image: string) {
  async function available(id: string) {
    return (
      (await docker(["image", "inspect", "--format", "{{.Id}}", id], {
        allowFailure: true,
      })) === id
    );
  }
  if (await available(image)) return image;
  const dir = join(out, "build");
  for (const file of readdirSync(dir)) {
    if (!file.startsWith("ph-evals-trial-") || !file.endsWith(".log")) continue;
    const log = readFileSync(join(dir, file), "utf8");
    for (const id of equivalentIndexes(log, image).reverse()) {
      if (await available(id)) return id;
    }
  }
  throw new Error("Original project image unavailable for replay: " + image);
}
