import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

/** Repacking a local runtime can preserve version, byte length and every mtime. */
export function runtimeDigest(root: string) {
  const dist = join(root, "dist");
  const hash = createHash("sha256");
  try {
    const meta = join(root, "package.json");
    if (existsSync(meta)) hash.update(readFileSync(meta));
    if (existsSync(dist)) {
      const files = readdirSync(dist, { recursive: true, withFileTypes: true })
        .filter(
          (file) => file.isFile() && /\.(?:[cm]?js|wasm)$/.test(file.name),
        )
        .map((file) =>
          relative(dist, join(file.parentPath, file.name)).split(sep).join("/"),
        )
        .sort();
      for (const file of files) {
        const source = readFileSync(join(dist, file));
        hash.update(JSON.stringify([file, source.length]));
        hash.update(source);
      }
    }
    return hash.digest("hex");
  } catch {
    return "unreadable";
  }
}

export function isRuntimePackage(name: string) {
  return (
    name === "document-model" ||
    name.startsWith("@powerhousedao/") ||
    name.startsWith("@renown/")
  );
}
