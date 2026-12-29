import fs from "node:fs";
import path from "node:path";

export const MANIFEST = "powerhouse.manifest.json";
const MODULE_DIRS = ["document-models", "editors", "subgraphs", "processors"];

/** Remembers the project's module folders, the files beside them and the
 * manifest. `ph-cli generate` adds folders and rewrites those files; the
 * returned function puts the project back as it was. */
export function rememberProjectCode(project: string): () => void {
  const at = (file: string) => path.join(project, file);
  const read = (file: string) => fs.readFileSync(at(file), "utf8");
  const entries = () =>
    MODULE_DIRS.flatMap((dir) =>
      fs.readdirSync(at(dir), { withFileTypes: true }).map((entry) => ({
        path: `${dir}/${entry.name}`,
        folder: entry.isDirectory(),
      })),
    );
  const files = new Map([[MANIFEST, read(MANIFEST)]]);
  const folders = new Set<string>();
  for (const entry of entries()) {
    if (entry.folder) folders.add(entry.path);
    else files.set(entry.path, read(entry.path));
  }
  return () => {
    // The files first: once they are back, nothing imports a new folder.
    for (const [file, content] of files) {
      if (!fs.existsSync(at(file)) || read(file) !== content) {
        fs.writeFileSync(at(file), content);
      }
    }
    for (const entry of entries()) {
      const known = entry.folder
        ? folders.has(entry.path)
        : files.has(entry.path);
      if (!known) fs.rmSync(at(entry.path), { recursive: true, force: true });
    }
  };
}
