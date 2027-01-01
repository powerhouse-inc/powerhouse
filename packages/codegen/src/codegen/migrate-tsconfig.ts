import { projectFiles } from "@powerhousedao/shared/clis";
import { globSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { ts } from "ts-morph";
import { withTemplateEntries } from "../file-builders/boilerplate/merge-project-config.js";
import {
  configKey,
  pathFrom,
  projectCompilerOptions,
  rebasePaths,
} from "../utils/project-paths.js";

type CompilerOptions = Record<string, unknown>;

// Options TypeScript 7 rejects outright.
const REMOVED_OPTIONS = [
  "charset",
  "downlevelIteration",
  "importsNotUsedAsValues",
  "keyofStringsOnly",
  "noImplicitUseStrict",
  "noStrictGenericChecks",
  "out",
  "outFile",
  "preserveValueImports",
  "suppressExcessPropertyErrors",
  "suppressImplicitAnyIndexErrors",
];

// Options TypeScript 7 only accepts as true, which is now the default.
const REMOVED_FALSE_OPTIONS = [
  "allowSyntheticDefaultImports",
  "alwaysStrict",
  "esModuleInterop",
];

const REMOVED_MODULE_RESOLUTION = ["classic", "node", "node10"];
const REMOVED_MODULES = ["amd", "none", "system", "umd"];
const REMOVED_TARGETS = ["es3", "es5"];
const NODE_MODULES = ["node16", "node18", "node20", "nodenext"];

function lower(value: unknown): string {
  return typeof value === "string" ? value.toLowerCase() : "";
}

// Rewrites the options TypeScript 7 removed; returns whether anything changed.
// `baseUrl` becomes explicit `paths`, plus a `*` entry for bare specifiers.
export function migrateCompilerOptions(
  options: CompilerOptions,
  source = "tsconfig.json",
): boolean {
  let changed = false;
  const drop = (key: string): void => {
    delete options[key];
    changed = true;
  };

  for (const key of REMOVED_OPTIONS) if (key in options) drop(key);
  for (const key of REMOVED_FALSE_OPTIONS) {
    if (options[key] === false) drop(key);
  }

  if (typeof options.baseUrl === "string") {
    options.paths = rebasePaths(
      options.baseUrl,
      options.paths as ts.MapLike<string[]> | undefined,
      true,
      source,
    );
    drop("baseUrl");
  }

  if (REMOVED_MODULES.includes(lower(options.module))) {
    options.module = "esnext";
    changed = true;
  }
  if (REMOVED_TARGETS.includes(lower(options.target))) {
    options.target = "es2015";
    changed = true;
  }
  if (REMOVED_MODULE_RESOLUTION.includes(lower(options.moduleResolution))) {
    if (NODE_MODULES.includes(lower(options.module))) {
      drop("moduleResolution");
    } else {
      options.moduleResolution = "bundler";
      changed = true;
    }
  }
  return changed;
}

const TSCONFIG = /^tsconfig(\..+)?\.json$/;

function readConfigs(projectDir: string, names: string[]) {
  const configs = [];
  for (const name of names) {
    const file = resolve(projectDir, name);
    const parsed = ts.parseConfigFileTextToJson(
      name,
      projectFiles.read(file) ?? "",
    );
    const config = parsed.config as
      | { compilerOptions?: CompilerOptions; extends?: unknown }
      | undefined;
    if (parsed.error || !config || typeof config !== "object") continue;
    const options = config.compilerOptions ?? {};
    if (typeof options !== "object") continue;
    configs.push({ name, file, config, options, nested: name.includes("/") });
  }
  return configs;
}

function nestedConfigs(projectDir: string) {
  return globSync("**/tsconfig*.json", {
    cwd: projectDir,
    withFileTypes: true,
    exclude: (entry) =>
      entry.isSymbolicLink() ||
      entry.name === "node_modules" ||
      entry.name === "dist",
  })
    .filter((entry) => entry.isFile() && TSCONFIG.test(entry.name))
    .map((entry) => relative(projectDir, join(entry.parentPath, entry.name)))
    .filter((name) => name.includes(sep))
    .map((name) => name.split(sep).join("/"))
    .sort();
}

type ProjectOptions = NonNullable<ReturnType<typeof projectCompilerOptions>>;

// Compare resolved targets. A child can inherit the base and paths from
// different entries of an extends array.
function effectivePaths(options: ProjectOptions) {
  return rebasePaths(
    options.configDirBase ?? options.baseUrl ?? options.pathsBasePath,
    options.paths,
    options.baseUrl !== undefined,
    options.source,
  );
}

function repairedPaths(
  file: string,
  before: ProjectOptions | undefined,
  planned: ReadonlyMap<string, string>,
) {
  if (
    !before?.baseUrl ||
    !before.dependencies.some((path) => planned.has(path))
  )
    return;
  const after = projectCompilerOptions(file, planned);
  if (
    !after ||
    isDeepStrictEqual(effectivePaths(before), effectivePaths(after))
  )
    return;
  // When a child keeps its own base, retain the targets it used to inherit.
  if (before.baseUrl === after.baseUrl) return before.paths ?? {};
  const base =
    before.configDirBase ??
    pathFrom(after.baseUrl ?? dirname(file), before.baseUrl, dirname(file));
  return rebasePaths(base, before.paths, true, before.source);
}

// Keep the child's settings and comments intact. The template merger inserts
// missing aliases, including "*". Existing arrays only change target strings.
function nestedConfigText(file: string, paths: ts.MapLike<string[]>) {
  const original = projectFiles.read(file) ?? "";
  const additions = JSON.stringify({ compilerOptions: { paths } }, null, 2);
  let text = withTemplateEntries(file, additions, original) ?? original;
  const source = ts.parseJsonText(file, text);
  let block: ts.Expression | undefined = source.statements[0]?.expression;
  for (const key of ["compilerOptions", "paths"]) {
    if (!block || !ts.isObjectLiteralExpression(block)) return text;
    block = block.properties
      .filter(ts.isPropertyAssignment)
      .findLast(
        (prop) => ts.isStringLiteral(prop.name) && prop.name.text === key,
      )?.initializer;
  }
  if (!block || !ts.isObjectLiteralExpression(block)) return text;
  for (const property of block.properties.toReversed()) {
    if (
      !ts.isPropertyAssignment(property) ||
      !ts.isStringLiteral(property.name) ||
      !ts.isArrayLiteralExpression(property.initializer)
    )
      continue;
    if (!Object.hasOwn(paths, property.name.text)) continue;
    const values = paths[property.name.text];
    const targets = property.initializer.elements;
    for (let i = targets.length - 1; i >= 0; i--) {
      const target = targets[i];
      const replacement = values.at(i);
      if (
        !ts.isStringLiteral(target) ||
        replacement === undefined ||
        target.text === replacement
      )
        continue;
      text =
        text.slice(0, target.getStart(source)) +
        JSON.stringify(replacement) +
        text.slice(target.end);
    }
  }
  return text;
}

// Remove unsupported options only in root configs. Nested configs can also
// own paths whose base is about to disappear, so repair just those paths.
export function migrateTsconfigFiles(projectDir: string): string[] {
  const files = projectFiles
    .list(projectDir)
    .filter((name) => TSCONFIG.test(name))
    .sort();
  const configs = readConfigs(projectDir, files);
  const planned = new Map<string, string>();
  for (const { file, config, options } of configs) {
    if (typeof options.baseUrl === "string") {
      planned.set(
        configKey(file),
        JSON.stringify({
          ...config,
          compilerOptions: { ...options, baseUrl: undefined },
        }),
      );
    }
  }
  if (planned.size)
    configs.push(...readConfigs(projectDir, nestedConfigs(projectDir)));

  // A child sees the parent's final paths regardless of filename order. Its
  // dependency set includes all the parent's dependencies and the child itself.
  const ordered = configs
    .map((entry) => ({
      ...entry,
      before:
        planned.size && entry.config.extends
          ? projectCompilerOptions(entry.file)
          : undefined,
    }))
    .sort(
      (a, b) =>
        (a.before?.dependencies.length ?? 0) -
        (b.before?.dependencies.length ?? 0),
    );
  const changed = [];
  for (const { name, file, config, options, nested, before } of ordered) {
    const paths = repairedPaths(file, before, planned);
    let contents: string;
    if (nested) {
      if (!paths) continue;
      contents = nestedConfigText(file, paths);
    } else {
      const removeBase = before?.baseUrl && typeof options.baseUrl === "string";
      if (removeBase) delete options.baseUrl;
      if (paths) options.paths = paths;
      if (!migrateCompilerOptions(options, name) && !paths && !removeBase)
        continue;
      contents = `${JSON.stringify({ ...config, compilerOptions: options }, null, 2)}\n`;
    }
    planned.set(configKey(file), contents);
    changed.push({ name, file, contents });
  }
  for (const { file, contents } of changed)
    projectFiles.writeSync(file, contents);
  return changed.map(({ name }) => name).sort();
}
