import { DOCUMENT_MODEL_ENTRY_FILES } from "@powerhousedao/shared/clis/definition-sources";
import {
  fileVersion,
  pathWithin,
  typeScriptPathsError,
} from "@powerhousedao/shared/clis/real-paths";
import { basename, dirname, join, resolve, sep } from "node:path";
import { ts } from "ts-morph";

const installed = /[\\/]node_modules[\\/]/;

// Record first reads in the discovery child, not when its reply arrives.
// An import can be repaired while the failed process is still exiting.
export function discoveryInputs(root: string) {
  const files = new Map<string, string>();
  const directories = new Map<string, string>();
  const configs = new Set<string>();
  function observe(file: string, includeInstalled = false, initial?: string) {
    file = resolve(file);
    if (files.has(file) || (!includeInstalled && installed.test(file)))
      return false;
    const version = initial ?? fileVersion([file]);
    files.set(file, version);
    // An imported module may exit before there is a final reply.
    process.send?.({ input: [file, version] });
    return true;
  }
  function configInput(
    file: string,
    includeInstalled: boolean,
    initial?: string,
  ) {
    if (observe(file, includeInstalled, initial)) configs.add(resolve(file));
  }
  const candidates = new Map<string, string>();
  const parsed = ts.getParsedCommandLineOfConfigFile(
    join(root, "tsconfig.json").split(sep).join("/"),
    {},
    {
      ...ts.sys,
      readDirectory: () => [],
      onUnRecoverableConfigFileDiagnostic: () => {},
      // Ask TypeScript for the exact config candidates even when the
      // package (or all of node_modules) has yet to be installed.
      directoryExists: (dir) =>
        installed.test(dir + "/") || ts.sys.directoryExists(dir),
      fileExists(file) {
        // TypeScript probes both "./base" and "./base.json" for an
        // extensionless extends, without reading a missing candidate.
        const lookup = installed.test(file);
        const initial = lookup ? fileVersion([file]) : undefined;
        const found = ts.sys.fileExists(file);
        if (lookup && !found && initial === "") candidates.set(file, initial);
        // A package install can replace a link while the old resolved file
        // is still present. Track the successful lookup as well as its read.
        if (basename(file) !== "package.json" && !ts.sys.directoryExists(file))
          configInput(file, found);
        return found;
      },
      readFile(file) {
        configInput(file, true);
        return ts.sys.readFile(file);
      },
    },
  );
  // A resolved extends only needs its selected files, not every failed
  // lookup along the way. A failed one must survive an install during
  // discovery, even if the native watcher ignores node_modules.
  if (parsed?.errors.some(({ code }) => code === 6053 || code === 5083))
    for (const [file, version] of candidates) configInput(file, true, version);
  const options = parsed?.options;
  const settings = {
    // This pass only records paths to watch. Keep observing the config
    // even if its aliases cannot be used until the author repairs them.
    ...(typeScriptPathsError(options?.paths) ? {} : options),
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    module: ts.ModuleKind.ESNext,
    allowJs: true,
  };
  function local(path: string) {
    return !installed.test(path) && pathWithin(root, path) !== null;
  }
  // Definition discovery deliberately skips the generated barrel and absent
  // models. Its relative imports still name the entries Studio must wait for.
  const barrel = join(root, "document-models/index.ts");
  const text = ts.sys.readFile(barrel);
  if (text) {
    for (const { fileName } of ts.preProcessFile(text).importedFiles) {
      if (
        !fileName.startsWith(".") ||
        !DOCUMENT_MODEL_ENTRY_FILES.some((name) =>
          fileName.endsWith("/" + name),
        )
      )
        continue;
      const dir = resolve(dirname(barrel), dirname(fileName));
      if (!local(dir)) continue;
      const entries = DOCUMENT_MODEL_ENTRY_FILES.map((name) => join(dir, name));
      if (!entries.some((entry) => ts.sys.fileExists(entry)))
        for (const entry of entries) observe(entry);
    }
  }
  function directory(path: string) {
    const dir = resolve(path);
    if (!directories.has(dir)) directories.set(dir, fileVersion([dir]));
  }
  function source(file: string) {
    if (!observe(file) || !/\.[cm]?[jt]sx?$/i.test(file)) return;
    const text = ts.sys.readFile(file);
    if (text === undefined) return;
    const { importedFiles } = ts.preProcessFile(text, true, true);
    for (const { fileName } of importedFiles) {
      const name = fileName.slice(0, 1) + fileName.slice(1).split(/[?#]/, 1)[0];
      if (name.startsWith("node:") || name.includes("\0")) continue;
      const candidates = new Set<string>();
      const { resolvedModule } = ts.resolveModuleName(name, file, settings, {
        ...ts.sys,
        // Collect the target directories even before a parent exists.
        directoryExists: (dir) => local(dir) || ts.sys.directoryExists(dir),
        fileExists(path) {
          if (local(path) && !path.endsWith("/package.json"))
            candidates.add(dirname(path));
          return ts.sys.fileExists(path);
        },
      });
      if (
        !resolvedModule ||
        /\.d\.[cm]?ts$/i.test(resolvedModule.resolvedFileName)
      ) {
        for (const dir of candidates) directory(dir);
        if (name.startsWith("/")) {
          directory(dirname(join(root, "public", name)));
          directory(dirname(join(root, name)));
        }
      }
    }
  }
  return { files, directories, configs, source };
}
