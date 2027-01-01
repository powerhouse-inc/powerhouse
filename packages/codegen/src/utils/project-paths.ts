import { typeScriptPathsError } from "@powerhousedao/shared/clis/real-paths";
import { projectFiles } from "@powerhousedao/shared/clis";
import {
  basename,
  dirname,
  posix,
  relative,
  resolve,
  sep,
  win32,
} from "node:path";
import { ts } from "ts-morph";

const CONFIG_DIR = "${configDir}";

export function configKey(path: string) {
  const file = resolve(path).split(sep).join("/");
  return ts.sys.useCaseSensitiveFileNames ? file : file.toLowerCase();
}

// The migration plans writes in memory. The inheritance chain must see the
// same configuration as the writer, including any parents in that plan.
export function projectCompilerOptions(
  file: string,
  changes?: ReadonlyMap<string, string>,
) {
  // Parse as an extended config. TypeScript's cache has the effective paths
  // *before* it expands ${configDir} to the current checkout's absolute path.
  const cache = new Map<string, ts.ExtendedConfigCacheEntry>();
  const dir = dirname(resolve(file));
  const { options } = ts.parseJsonConfigFileContent(
    { extends: resolve(file) },
    {
      ...ts.sys,
      readDirectory: () => [],
      fileExists: (path) =>
        changes?.has(configKey(path)) ||
        (projectFiles.exists(path) && !ts.sys.directoryExists(path)),
      readFile: (path) =>
        changes?.get(configKey(path)) ?? projectFiles.read(path),
    },
    dir,
    undefined,
    undefined,
    undefined,
    undefined,
    cache,
  );
  const raw = cache.get(configKey(file))?.extendedConfig?.options;
  if (!raw) return;
  return {
    source: basename(file),
    baseUrl: options.baseUrl,
    configDirBase: raw.baseUrl?.startsWith(CONFIG_DIR)
      ? raw.baseUrl
      : undefined,
    paths: raw.paths,
    pathsBasePath:
      typeof raw.pathsBasePath === "string" ? raw.pathsBasePath : dir,
    dependencies: [...cache.keys()],
  };
}

export function pathFrom(base: string, target: string, configDir: string) {
  const drive = /^[a-z]:[\\/]/i;
  const from =
    drive.test(base) || drive.test(target) ? win32.relative : relative;
  const path = from(base, target).replaceAll("\\", "/");
  if (win32.isAbsolute(path)) {
    // A different drive cannot be expressed relative to the base. Anchor
    // project paths at the consuming config instead of today's checkout.
    const local = from(configDir, target).replaceAll("\\", "/");
    if (win32.isAbsolute(local)) return path;
    return local ? `${CONFIG_DIR}/${local}` : CONFIG_DIR;
  }
  if (path.startsWith("../") || path === "..") return path;
  return path ? `./${path}` : ".";
}

function rebasePath(baseUrl: string, target: string): string {
  const path = target.replaceAll("\\", "/");
  if (win32.isAbsolute(path) || path.startsWith(CONFIG_DIR)) return path;
  // A configDir target already starts at the consuming tsconfig. Keep the
  // marker outside join so that "../" can never cancel it.
  if (baseUrl.startsWith(CONFIG_DIR)) {
    const base = baseUrl.replace(CONFIG_DIR, ".").replaceAll("\\", "/");
    return `${CONFIG_DIR}/${posix.join(base, path)}`;
  }
  const joined = win32.join(baseUrl, path).replaceAll("\\", "/");
  return win32.isAbsolute(joined) || joined === ".." || joined.startsWith("../")
    ? joined
    : `./${joined}`;
}

export function rebasePaths(
  baseUrl: string,
  paths: ts.MapLike<string[]> | undefined,
  includeBase = false,
  source = "tsconfig.json",
) {
  const issue = typeScriptPathsError(paths);
  if (issue) throw new Error("Invalid " + source + ". " + issue);
  const rebased = Object.fromEntries(
    Object.entries(paths ?? {}).map(([pattern, targets]) => [
      pattern,
      targets.map((t) => rebasePath(baseUrl, t)),
    ]),
  );
  if (includeBase) rebased["*"] ??= [rebasePath(baseUrl, "*")];
  return rebased;
}

// TypeScript replaces a parent's whole paths object when a child adds one key.
// Copy only effective mappings. An explicit child paths (even {}) has already
// opted out of the parent's entries.
export function projectPathDefaults(
  file: string,
  template: string,
  existing: string,
) {
  const config = ts.parseConfigFileTextToJson(file, existing);
  const own = config.config as
    | {
        extends?: unknown;
        compilerOptions?: { baseUrl?: unknown; paths?: unknown };
      }
    | undefined;
  if (config.error || (!own?.extends && !own?.compilerOptions?.baseUrl)) return;
  const options = projectCompilerOptions(file);
  if (!options) return;
  const dir = dirname(resolve(file));
  const base = options.baseUrl ?? dir;
  const inherited = own.compilerOptions?.paths === undefined && options.paths;
  const ownBase = own.compilerOptions?.baseUrl;
  const absoluteBase = typeof ownBase === "string" && win32.isAbsolute(ownBase);
  if (!inherited && base === dir && !absoluteBase) return;
  const source = options.baseUrl ?? options.pathsBasePath;
  const defaults = ts.parseConfigFileTextToJson(file, template).config as {
    compilerOptions: { paths: ts.MapLike<string[]> };
  };
  const templateBase = absoluteBase ? CONFIG_DIR : pathFrom(base, dir, dir);
  const paths = {
    ...rebasePaths(templateBase, defaults.compilerOptions.paths),
    ...(inherited &&
      (source === base
        ? inherited
        : rebasePaths(
            pathFrom(base, source, dir),
            inherited,
            false,
            options.source,
          ))),
  };
  return JSON.stringify({ compilerOptions: { paths } });
}
