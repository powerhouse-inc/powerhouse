import { MODEL_FACTORY_ENTRIES } from "@powerhousedao/shared/clis/definition-sources";
import { pathWithin } from "@powerhousedao/shared/clis/real-paths";
import { createPathsMatcher } from "get-tsconfig";
import { dirname, join, resolve } from "node:path";
import { imports } from "resolve.exports";
import ts from "typescript-5.9";
import { readConfigObject } from "../definition-source-resolution.js";

function packageOf(specifier: string) {
  if (/^(?:[./#]|[a-z]+:)/i.test(specifier)) return;
  return specifier
    .split("/")
    .slice(0, specifier.startsWith("@") ? 2 : 1)
    .join("/");
}

type RuntimeImport =
  | { kind: "module"; resolved: ts.ResolvedModuleFull }
  | { kind: "external"; name: string | undefined; specifier?: string }
  | { kind: "asset"; file: string }
  | { kind: "missing" };

function declaredPackage(
  manifest: Readonly<Record<string, unknown>>,
  name: string | undefined,
) {
  if (!name) return false;
  return [
    "dependencies",
    "devDependencies",
    "optionalDependencies",
    "peerDependencies",
  ].some((key) => {
    const section = manifest[key];
    return (
      section && typeof section === "object" && Object.hasOwn(section, name)
    );
  });
}

function packageScope(
  root: string,
  from: string,
  host: ts.ModuleResolutionHost,
) {
  const file = ts.findConfigFile(
    dirname(from),
    (path) => pathWithin(root, path) !== null && host.fileExists(path),
    "package.json",
  );
  if (!file) return;
  const result = readConfigObject(file);
  if (result.ok) return { dir: dirname(file), manifest: result.value };
}

function importTarget(
  scope: ReturnType<typeof packageScope>,
  specifier: string,
  options: ts.CompilerOptions,
  host: ts.ModuleResolutionHost,
): RuntimeImport | undefined {
  if (!scope) return;
  let target: string | undefined;
  try {
    target = imports(scope.manifest, specifier, {
      conditions: ["module", "development"],
    })?.[0];
  } catch {
    return;
  }
  if (!target) return;
  if (target.startsWith("./")) {
    const file = resolve(scope.dir, target);
    return host.fileExists(file) ? { kind: "asset", file } : undefined;
  }
  const name = packageOf(target);
  // A nested scope can use a package installed at an ancestor. A declaration
  // in the nearest manifest is sufficient before install, but not necessary.
  if (
    declaredPackage(scope.manifest, name) ||
    (name &&
      ts.resolveModuleName(
        target,
        join(scope.dir, "package.json"),
        options,
        host,
      ).resolvedModule?.isExternalLibraryImport)
  )
    return { kind: "external", name, specifier: target };
}

// Vite resolves a URL's physical file before loading its bytes. In particular
// a raw .js request can use the corresponding .ts file, but a real .js wins.
function assetFile(path: string): string | undefined {
  const extensions = [".mjs", ".js", ".mts", ".ts", ".jsx", ".tsx", ".json"];
  const candidates = [path];
  if (/\.[cm]?jsx?$/.test(path)) {
    candidates.push(path.replace(/j(sx?)$/, "t$1"));
    if (path.endsWith(".js")) candidates.push(path.slice(0, -3) + ".tsx");
  }
  candidates.push(...extensions.map((ext) => path + ext));
  const file = candidates.find((file) => ts.sys.fileExists(file));
  if (file || !ts.sys.directoryExists(path)) return file;
  return extensions
    .map((ext) => join(path, "index" + ext))
    .find((file) => ts.sys.fileExists(file));
}

// TypeScript resolves executable modules. For Vite assets we need the actual
// file, even when a declaration of the same name would satisfy the type checker.
export function runtimeImports(
  root: string,
  options: ts.CompilerOptions,
  host: ts.ModuleResolutionHost,
) {
  // A named paths mapping denotes a local target. Neither baseUrl nor
  // a catch-all "*" alone should turn every uninstalled package into one.
  const base = options.baseUrl ?? root;
  const { "*": wildcard = [], ...named } = options.paths ?? {};
  const paths = createPathsMatcher({
    path: join(root, "tsconfig.json"),
    config: {
      compilerOptions: {
        paths: Object.fromEntries(
          Object.entries(named).map(([key, values]) => [
            key,
            values.map((value) => resolve(base, value)),
          ]),
        ),
      },
    },
  });
  // Compare physical entry files for path aliases. A tsconfig path with a
  // familiar name might also point at an entirely local implementation.
  const installedOptions = { ...options };
  delete installedOptions.paths;
  delete installedOptions.baseUrl;
  const installed = new Map<string, Map<string, string>>();
  const physicalPath = (file: string) => resolve(host.realpath?.(file) ?? file);
  function factoryEntry(file: string, from: string) {
    const directory = dirname(from);
    let entries = installed.get(directory);
    if (!entries) {
      entries = new Map();
      for (const name of MODEL_FACTORY_ENTRIES) {
        const resolved = ts.resolveModuleName(
          name,
          from,
          installedOptions,
          host,
        ).resolvedModule;
        if (!resolved?.isExternalLibraryImport) continue;
        const path = physicalPath(resolved.resolvedFileName);
        if (!entries.has(path)) entries.set(path, name);
      }
      installed.set(directory, entries);
    }
    return entries.get(physicalPath(file));
  }
  return (text: string, from: string): RuntimeImport => {
    // A leading # belongs to a package import, not the URL fragment.
    const name = text.slice(0, 1) + text.slice(1).split(/[?#]/, 1)[0];
    const asset = /[?&](?:raw|url|init)(?:[&#=]|$)/.test(text);
    // A declaration file can itself be requested as text.
    const physical = asset ? ts.sys : host;
    const relative = ts.isExternalModuleNameRelative(name);
    const local = relative || /^(?:#|@\/|~\/)/.test(name);
    const url = name.startsWith("/");
    if (url) {
      const publicDir = join(root, "public");
      const file = join(publicDir, name);
      if (pathWithin(publicDir, file) !== null && physical.fileExists(file))
        return { kind: "asset", file };
    }
    // A package imports alias can point to a declared dependency. Resolve
    // its name before TypeScript follows a workspace link into another root.
    const mapped = name.startsWith("#")
      ? importTarget(
          packageScope(root, from, host),
          name,
          installedOptions,
          physical,
        )
      : undefined;
    if (mapped?.kind === "external")
      return asset ? { kind: "external", name: mapped.name } : mapped;
    const specifier = url ? resolve(root, "." + name) : name;
    const aliases = !relative && paths ? paths(name) : [];
    if (!asset) {
      const { resolvedModule } = ts.resolveModuleName(
        specifier,
        from,
        options,
        host,
      );
      if (
        resolvedModule &&
        text === name &&
        (aliases.length || /(?:^|[\\/])node_modules[\\/]/.test(name))
      ) {
        const entry = factoryEntry(resolvedModule.resolvedFileName, from);
        if (entry)
          return { kind: "external", name: packageOf(entry), specifier: entry };
      }
      if (resolvedModule && !resolvedModule.isExternalLibraryImport)
        return { kind: "module", resolved: resolvedModule };
      if (resolvedModule)
        return {
          kind: "external",
          name: packageOf(name) ?? resolvedModule.packageId?.name,
        };
    }
    const candidates = url
      ? [specifier, name]
      : relative
        ? [resolve(dirname(from), name)]
        : aliases.length
          ? aliases
          : wildcard.map((pattern) =>
              resolve(
                base,
                pattern.replace("*", () => name),
              ),
            );
    for (const candidate of candidates) {
      if (asset) {
        const file = assetFile(candidate);
        if (file) return { kind: "asset", file };
        continue;
      }
      // A mapping can deliberately redirect a library to an empty declaration stub.
      if (
        host.fileExists(candidate) ||
        (aliases.length &&
          /\.d\.[cm]?ts$/i.test(candidate) &&
          ts.sys.fileExists(candidate))
      )
        return { kind: "asset", file: candidate };
    }
    if (mapped) return mapped;
    const dependency = packageOf(name);
    if (
      local ||
      (aliases.length &&
        !declaredPackage(
          packageScope(root, from, host)?.manifest ?? {},
          dependency,
        ))
    ) {
      return { kind: "missing" };
    }
    return { kind: "external", name: dependency };
  };
}
