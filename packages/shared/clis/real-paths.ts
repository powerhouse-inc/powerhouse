import { lstatSync, readlinkSync, realpathSync, statSync } from "node:fs";
import {
  basename,
  dirname,
  isAbsolute,
  relative,
  resolve,
  sep,
} from "node:path";

/**
 * The absolute path with symlinks, and case where the filesystem ignores it,
 * resolved as far as the path exists, so a path not written yet is judged
 * against its real parent. A dangling symlink resolves to where it points:
 * it is not where the path lives, and following it is what a later write
 * through it does.
 */
export function realPathThroughExistingParent(path: string): string {
  const absolute = resolve(path);
  let ancestor = absolute;
  while (lstatSync(ancestor, { throwIfNoEntry: false }) === undefined) {
    const parent = dirname(ancestor);
    if (parent === ancestor) break;
    ancestor = parent;
  }
  let real: string;
  try {
    real = realpathSync.native(ancestor);
  } catch (error) {
    if (
      !(error instanceof Error && "code" in error && error.code === "ENOENT") ||
      !lstatSync(ancestor, { throwIfNoEntry: false })?.isSymbolicLink()
    )
      throw error;
    real = realPathThroughExistingParent(
      resolve(dirname(ancestor), readlinkSync(ancestor)),
    );
  }
  return resolve(real, relative(ancestor, absolute));
}

/** `path` relative to `root` when it is `root` or inside it, else null. */
export function pathWithin(root: string, path: string): string | null {
  const inside = relative(root, path);
  return inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside)
    ? null
    : inside;
}

/** Only the project's own file tree can be written and restored together. */
export function assertUnlinkedProjectFile(
  projectDir: string,
  path: string,
): void {
  const root = resolve(projectDir);
  const local = pathWithin(root, resolve(root, path));
  if (!local) throw new Error(`${path} is not a file inside this project.`);
  let current = resolve(root, local);
  while (current !== root) {
    if (lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) {
      const link = relative(root, current).split(sep).join("/");
      throw new Error(
        `${link} is a symbolic link. Replace it with a regular project file or directory before writing. Its target was not changed.`,
      );
    }
    current = dirname(current);
  }
}

interface ConfigDiagnostic {
  code: number;
  start?: number | undefined;
  length?: number | undefined;
  messageText?: unknown;
  file?: { fileName: string; text: string } | undefined;
}

// Both compilers can return partial options on these errors. Discovery
// deliberately skips enumeration (TS18003) and permits newer project flags.
const importConfigErrors = new Map([
  [18000, "Circular configuration inheritance"],
  [18051, "Empty extends entry"],
  [6053, "Cannot find an extended configuration"],
  [5083, "Cannot read an extended configuration"],
  [5024, "Invalid configuration value"],
  [5092, "Expected a configuration object"],
]);

// An inherited file can be outside the package. Keep the relative path for
// monorepo layouts, or just the filename across different Windows drives.
function configName(root: string, config: string, file: string) {
  const local = pathWithin(root, file);
  if (local) return local.split(sep).join("/");
  // Absolute extends values can spell the same tree through a link, such
  // as /var and /private/var. Prefer the shorter project-relative spelling.
  let name = relative(root, file);
  try {
    const real = relative(root, realPathThroughExistingParent(file));
    if (
      !isAbsolute(real) &&
      (isAbsolute(name) || real.split(sep).length < name.split(sep).length)
    )
      name = real;
  } catch {
    // An inaccessible parent must not hide the original compiler diagnostic.
  }
  const display = isAbsolute(name) ? basename(name) : name.split(sep).join("/");
  // A config found by walking up from the entry can also be an explicit
  // extends target. Only the former is the parent project configuration.
  return relative(config, file) === ""
    ? `the parent tsconfig.json at ${display}`
    : display;
}

function importConfigIssue(
  describe: (file: string) => string,
  { code, file, start, length, messageText }: ConfigDiagnostic,
  unreadable: string | undefined,
) {
  const reason =
    code === 5024 && typeof messageText === "string"
      ? messageText.replace(/\.$/, "")
      : importConfigErrors.get(code);
  if (!reason) return;
  // TS6053 points to the authored extends string. TS5083 has no source
  // location and its localized message contains the absolute system path.
  let target =
    code === 5083 && unreadable ? " " + JSON.stringify(unreadable) : "";
  if (code === 6053 && file && start !== undefined && length) {
    const entry = file.text.slice(start, start + length);
    try {
      const path: unknown = JSON.parse(entry);
      if (typeof path === "string") {
        const normalized = path.replaceAll("\\", "/");
        const name = /^(?:[a-z]:)?\//i.test(normalized)
          ? normalized.split("/").at(-1)
          : normalized;
        if (
          name &&
          /^[@.\p{L}\p{N}_()+-][@.\p{L}\p{M}\p{N}_ +()/-]*$/u.test(name)
        )
          target = " " + JSON.stringify(name);
      }
    } catch {
      // The compiler may point inside an incomplete string. Keep its line.
    }
  }
  const name = file && describe(file.fileName);
  const line =
    file && start !== undefined
      ? file.text.slice(0, start).split(/\r\n?|\n/).length
      : undefined;
  return `${reason}${target}${name ? " in " + name : ""} (TS${code}${line ? ", line " + line : ""}).`;
}

/** Use the caller's TypeScript runtime. The CLI and tooling can load different versions. */
export function readTypeScriptConfig<
  System extends { readFile(file: string): string | undefined },
  Options extends { paths?: unknown },
>(
  compiler: {
    sys: System;
    parseConfigFileTextToJson(
      file: string,
      text: string,
    ): {
      error?: { code: number; start?: number | undefined } | undefined;
    };
    getParsedCommandLineOfConfigFile(
      file: string,
      overrides: undefined,
      host: System & {
        onUnRecoverableConfigFileDiagnostic(error: { code: number }): void;
      },
    ): { options: Options; errors: readonly ConfigDiagnostic[] } | undefined;
  },
  root: string,
  config: string | undefined,
) {
  if (!config) return {};
  const describe = (file: string) => configName(root, config, file);
  let issue: string | undefined;
  let unreadable: string | undefined;
  // TypeScript compares the path argument against the slash-normalized
  // diagnostic source name. Backslashes can cause an internal assertion.
  const parsed = compiler.getParsedCommandLineOfConfigFile(
    config.split(sep).join("/"),
    undefined,
    {
      ...compiler.sys,
      readDirectory: () => [],
      readFile(file: string) {
        const text = compiler.sys.readFile(file);
        if (issue || file.endsWith("/package.json")) return text;
        if (text === undefined) {
          unreadable ??= describe(file);
          return text;
        }
        // The parser can return partial options without a syntax diagnostic.
        // Check the same bytes, including any extended JSONC configuration.
        const { error } = compiler.parseConfigFileTextToJson(file, text);
        if (error) {
          const name = describe(file);
          const line = text.slice(0, error.start ?? 0).split(/\r\n?|\n/).length;
          issue = `Cannot parse ${name} (TS${error.code}, line ${line}).`;
        }
        return text;
      },
      onUnRecoverableConfigFileDiagnostic(error) {
        issue ??= `Cannot read tsconfig.json (TS${error.code}).`;
      },
    },
  );
  for (const error of parsed?.errors ?? []) {
    issue ??= importConfigIssue(describe, error, unreadable);
  }
  issue ??= typeScriptPathsError(parsed?.options.paths);
  return issue ? { issue } : { options: parsed?.options };
}

/**
 * TypeScript returns paths before it checks the shape of each target list.
 * Check them before either resolving imports or moving their base directory.
 */
export function typeScriptPathsError(paths: unknown): string | undefined {
  if (paths === undefined) return;
  if (!paths || typeof paths !== "object" || Array.isArray(paths))
    return "compilerOptions.paths must be an object.";
  for (const [name, targets] of Object.entries(paths)) {
    if (
      !Array.isArray(targets) ||
      !targets.length ||
      !targets.every((target) => typeof target === "string")
    )
      return `compilerOptions.paths[${JSON.stringify(name)}] must be a nonempty array of strings.`;
  }
}

/** Compare watched inputs across processes, including a replace by rename. */
export function fileVersion(files: readonly string[]) {
  return files
    .map((file) => {
      try {
        const stat = statSync(file, { bigint: true, throwIfNoEntry: false });
        return (
          stat && [stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join("/")
        );
      } catch {
        // The loader reports unreadable files when it reloads them.
        return "unreadable";
      }
    })
    .join("|");
}
