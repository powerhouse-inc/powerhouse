import { readFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { temporaryDir } from "./host-fixture-process.js";
import {
  cleanProject,
  installArchive,
  pack,
  runIn,
} from "./host-fixture-package.js";

// The partner gets an npm tarball and the shared runtime peers, outside the
// author's source and tsconfig. Resolve its public browser exports as installed.
export function installInPartner() {
  const root = cleanProject();
  runIn(root, "pnpm", ["run", "build"]);
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  // npm scans the entire dependency tree when it is in the package folder.
  // Keep the builder dependencies available to lifecycle scripts one level up.
  const staging = temporaryDir();
  renameSync(join(root, "node_modules"), join(staging, "node_modules"));
  renameSync(root, join(staging, "source"));
  const archive = pack(join(staging, "source"));
  const partner = installArchive(
    archive,
    pkg.name,
    Object.keys(pkg.peerDependencies),
  );
  function exported(subpath: string) {
    const specifier = JSON.stringify(pkg.name + subpath);
    return runIn(partner.root, "node", [
      "--conditions=browser",
      "--input-type=module",
      "-e",
      "console.log(import.meta.resolve(" + specifier + "))",
    ]).trim();
  }
  function read(subpath: string) {
    return readFileSync(fileURLToPath(exported(subpath)), "utf8");
  }
  return {
    ...partner,
    exported,
    read,
    manifest: JSON.parse(read("/manifest")),
  };
}
