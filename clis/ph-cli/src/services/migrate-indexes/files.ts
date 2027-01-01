import {
  indexMigrationFixtures,
  indexMigrationMappings,
  inspectLegacyIndexSources,
  type IndexMigrationFixtures,
  type IndexMigrationMapping,
  type LegacyIndexExport,
  type LegacyIndexSource,
  type SubgraphMigrationFile,
} from "@powerhousedao/codegen";
import { parseIndexMigrationReport } from "document-model/tooling";
import { createHash } from "node:crypto";
import {
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { getGitHash, getVersion } from "../../get-version.js";
import {
  assertChangesWritable,
  readProjectFiles,
  toPosix,
} from "../project-files.js";

const inputs = /\.(?:[cm]?[jt]sx?|graphql|gql|json|ya?ml|lock)$/;
const compiled = /^(?:dist|build)\//;

export type Files = ReadonlyMap<string, string>;
export type Review = {
  mapping: IndexMigrationMapping;
  fixtures?: IndexMigrationFixtures;
};
export type Inventory = {
  files: Files;
  sources: readonly LegacyIndexSource[];
  compiled: readonly LegacyIndexSource[];
  exports: ReadonlyMap<string, readonly LegacyIndexExport[]>;
};

export type SavedPreview = {
  path: string;
  planDigest: string;
  preamble: string;
};

function readSavedReport(bytes: Buffer) {
  const prefix = bytes.length >= 2 ? bytes.readUInt16BE(0) : 0;
  const encoding =
    prefix === 0xfeff ? "utf-16be" : prefix === 0xfffe ? "utf-16le" : "utf-8";
  if (encoding === "utf-8" && !bytes.includes('"powerhouse.index-migration"'))
    return;
  try {
    const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
    const report = parseIndexMigrationReport(JSON.parse(text));
    const bomLength = encoding !== "utf-8" ? 2 : bytes[0] === 0xef ? 3 : 0;
    return { report, preamble: bytes.toString("utf8", 0, bomLength) };
  } catch {
    // Unrecognized files still contribute to the reviewed package.
    return;
  }
}

export function readPackage(
  root: string,
  onSymlink: (path: string) => void = (path) => {
    throw new Error(
      `${path} is a symbolic link. Cannot verify the migration inputs.`,
    );
  },
  onPreview?: (preview: SavedPreview) => void,
): Map<string, string> {
  const files = new Map<string, string>();
  const outputFile = fstatSync(1);
  const sources = readProjectFiles(root, inputs, (path) => {
    if (
      inputs.test(path) ||
      /^(?:document-models|indexes|subgraphs|workflows)(?:\/|$)/.test(path)
    )
      onSymlink(path);
  });
  for (const [path, bytes] of sources) {
    const text = bytes.toString("utf8");
    if (path.endsWith(".json")) {
      if (!text && outputFile.isFile()) {
        const file = lstatSync(join(root, path));
        if (file.dev === outputFile.dev && file.ino === outputFile.ino)
          continue;
      }
      const saved = readSavedReport(bytes);
      if (saved) {
        const { report, preamble } = saved;
        if (report.dryRun && report.status === "ready") {
          onPreview?.({ path, planDigest: report.planDigest, preamble });
        }
        continue;
      }
    }
    files.set(path, text);
  }
  for (const output of ["dist", "build"]) {
    const dir = join(root, output);
    const stat = lstatSync(dir, { throwIfNoEntry: false });
    if (stat?.isSymbolicLink()) onSymlink(output);
    if (!stat?.isDirectory()) continue;
    for (const entry of readdirSync(dir, {
      recursive: true,
      withFileTypes: true,
    })) {
      const absolute = join(entry.parentPath, entry.name);
      const path = toPosix(relative(root, absolute));
      if (entry.isSymbolicLink()) onSymlink(path);
      if (!entry.isFile() || !/\.(?:[cm]?js|d\.[cm]?ts)$/.test(entry.name))
        continue;
      const bytes = readFileSync(absolute, "utf8");
      if (mayReferenceHelper(bytes)) files.set(path, bytes);
    }
  }
  return files;
}

function mayReferenceHelper(text: string) {
  return /defineIndexSubgraph|assertIndexAccessComplete|Index(?:SubgraphDefinition|RowShape|Query(?:Handler)?|(?:Field)?Access)\b|powerhouse\.subgraph\.index/.test(
    text,
  );
}

export function inventoryOf(files: Files, includeExports = false): Inventory {
  const exports = new Map<string, readonly LegacyIndexExport[]>();
  const mentions =
    includeExports || [...files.values()].some(mayReferenceHelper)
      ? inspectLegacyIndexSources(files, (path, symbols) =>
          exports.set(path, symbols),
        )
      : [];
  return {
    files,
    exports,
    sources: mentions.filter((item) => !compiled.test(item.source.slice(2))),
    compiled: mentions.filter((item) => compiled.test(item.source.slice(2))),
  };
}

export function hash(value: string) {
  return "sha256:" + createHash("sha256").update(value).digest("hex");
}

export function inputsDigest(files: Files) {
  const digests = [...files.keys()]
    .sort()
    .map((path) => [path, hash(files.get(path)!)]);
  return hash(JSON.stringify([getVersion(), getGitHash(), digests]));
}

export function reviewedDigest(
  files: Files,
  plan: readonly unknown[],
  expected: string | undefined,
  previews: readonly SavedPreview[],
) {
  const digest = (inputs: Files) =>
    hash(JSON.stringify([inputsDigest(inputs), ...plan]));
  const canonical = digest(files);
  if (!expected || expected === canonical) return canonical;
  // PowerShell can create a piped output before the CLI starts. Reconstruct
  // just that placeholder and require an exact match of the entire plan.
  for (const { path, planDigest, preamble } of previews) {
    if (planDigest !== expected) continue;
    const inputs = new Map(files);
    for (const value of new Set(["", preamble])) {
      const candidate = digest(inputs.set(path, value));
      if (candidate === expected) return candidate;
    }
  }
  return canonical;
}

export const migrationTarget =
  /^(?:(?:document-models|indexes|subgraphs)\/.+|index)\.[cm]?[jt]sx?$/;

function local(root: string, specifier: string) {
  if (
    isAbsolute(specifier) ||
    /[\\:\0]/.test(specifier) ||
    specifier
      .replace(/^\.\//, "")
      .split("/")
      .some((part) => !part || part === "." || part === "..")
  ) {
    throw new Error(
      "Use a package-relative migration path without parent directories.",
    );
  }
  const path = toPosix(relative(resolve(root), resolve(root, specifier)));
  assertChangesWritable(root, [{ path }]);
  return path;
}

export function readReview(root: string, inventory: Inventory, input?: string) {
  const reviews = new Map<string, Review>();
  const edits = new Map<string, SubgraphMigrationFile>();
  const files = inventory.files;
  const read = (path: string) => {
    const value = files.get(local(root, path));
    if (value === undefined)
      throw new Error(
        `Missing ${path}. Use a regular, versioned package file.`,
      );
    return value;
  };
  if (input === undefined)
    return { reviews, edits, mappingPath: null, against: undefined };
  const mapping = indexMigrationMappings.parse(JSON.parse(read(input)));
  const add = ({
    source,
    candidate,
  }: {
    source: string;
    candidate: string;
  }) => {
    const path = local(root, source);
    if (
      !migrationTarget.test(path) ||
      /^(?:document-models|indexes|subgraphs)\//.test(candidate.slice(2)) ||
      /^index\.[cm]?[jt]sx?$/.test(candidate.slice(2))
    ) {
      throw new Error(
        `Stage ${source} outside the discovered document-models, indexes and subgraphs directories.`,
      );
    }
    if (edits.has(path))
      throw new Error(`Duplicate migration target ${source}.`);
    edits.set(path, {
      path,
      before: files.get(path) ?? null,
      after: read(candidate),
    });
  };
  for (const subgraph of mapping.subgraphs) {
    if (
      new Set(subgraph.fields.map((field) => field.coordinate)).size !==
      subgraph.fields.length
    ) {
      throw new Error(`Duplicate field mapping in ${subgraph.source}.`);
    }
    add(subgraph);
    reviews.set(subgraph.source, {
      mapping: subgraph,
      ...(subgraph.fixtures && {
        fixtures: indexMigrationFixtures.parse(
          JSON.parse(read(subgraph.fixtures)),
        ),
      }),
    });
  }
  for (const change of mapping.changes ?? []) add(change);
  return {
    reviews,
    edits,
    mappingPath: local(root, input),
    against:
      mapping.against === undefined
        ? undefined
        : (JSON.parse(read(mapping.against)) as unknown),
  };
}

export function applyToFiles(
  files: Files,
  changes: readonly SubgraphMigrationFile[],
) {
  const staged = new Map(files);
  for (const change of changes) {
    if (change.after === null) staged.delete(change.path);
    else staged.set(change.path, change.after);
  }
  return staged;
}

export async function inStagedPackage<T>(
  root: string,
  files: Files,
  run: (dir: string) => Promise<T>,
) {
  const dir = mkdtempSync(join(tmpdir(), "ph-index-migration-"));
  try {
    for (const [path, text] of files) {
      if (compiled.test(path)) continue;
      const target = join(dir, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, text);
    }
    for (let parent = resolve(root); ; parent = dirname(parent)) {
      const dependencies = join(parent, "node_modules");
      if (existsSync(dependencies)) {
        symlinkSync(
          dependencies,
          join(dir, "node_modules"),
          process.platform === "win32" ? "junction" : "dir",
        );
        break;
      }
      if (parent === dirname(parent)) break;
    }
    return await run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
