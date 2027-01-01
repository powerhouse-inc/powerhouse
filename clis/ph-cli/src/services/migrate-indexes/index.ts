import type {
  LegacyIndexSource,
  SubgraphMigrationFile,
} from "@powerhousedao/codegen";
import { subgraphDirContents } from "@powerhousedao/codegen/utils";
import { join } from "node:path";
import type { MigrateSubgraphsOptions } from "../migrate-subgraphs.js";
import { outdatedDependency } from "../installed-version.js";
import { assertChangesWritable, errorText } from "../project-files.js";
import { checkConsumers } from "./consumers.js";
import {
  applyToFiles,
  hash,
  inputsDigest,
  inStagedPackage,
  inventoryOf,
  readPackage,
  readReview,
  reviewedDigest,
  type SavedPreview,
  type Files,
  type Inventory,
  type Review,
} from "./files.js";
import { inspectFields } from "./proof.js";
import {
  block,
  newReport,
  problem,
  renderMigration,
  type MigrationReport,
} from "./report.js";
import {
  commitMigration,
  MigrationConflict,
  recoverMigration,
} from "./transaction.js";
import { MigrationLoadError, verifyCandidates } from "./verify.js";

type Ordinary = (options: MigrateSubgraphsOptions) => Promise<0 | 1>;
type Diff = (file: SubgraphMigrationFile) => string;
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const directoryOf = (source: LegacyIndexSource) =>
  /^\.\/subgraphs\/([^/]+)\//.exec(source.source)?.[1];

function reviewExports(
  inventory: Inventory,
  staged: Inventory | undefined,
  report: MigrationReport,
  edits: ReadonlyMap<string, SubgraphMigrationFile>,
) {
  const classes = new Map(
    inventory.sources.map((source) => [
      source.source.slice(2),
      source.className,
    ]),
  );
  for (const [path, previous] of inventory.exports) {
    const indexed = previous.filter(
      (item) =>
        item.target && classes.get(item.target.file) === item.target.name,
    );
    if (!edits.has(path) && !classes.has(path) && !indexed.length) continue;
    const specifier = "./" + path;
    if (!staged) {
      report.inventory.exports.push({
        source: specifier,
        names:
          inventory.sources.find((source) => source.source === specifier)
            ?.exports ?? previous.map((item) => item.name).sort(),
      });
      continue;
    }
    const current = staged.exports.get(path) ?? [];
    for (const symbol of previous) {
      const replacement = current.find((item) => item.name === symbol.name);
      if (
        replacement &&
        (!symbol.type || replacement.type) &&
        (!symbol.value || replacement.value) &&
        (!indexed.includes(symbol) ||
          (replacement.target?.file === symbol.target?.file &&
            replacement.target?.name === symbol.target?.name))
      )
        continue;
      const message =
        "The replacement drops or redirects export " +
        symbol.name +
        " from " +
        specifier +
        ".";
      const repair =
        "Preserve the previous class, aliases and type exports at the same package entries.";
      const fields = report.fields.filter(
        (field) =>
          field.source === specifier ||
          field.source.slice(2) === symbol.target?.file,
      );
      if (!fields.length) problem(report, message, repair, specifier);
      for (const field of fields)
        block(report, field, ["schema"], message, repair, true);
    }
  }
  report.inventory.exports.sort((a, b) => compare(a.source, b.source));
}

function inspectUnit(
  options: MigrateSubgraphsOptions,
  inventory: Inventory,
  report: MigrationReport,
  reviews: ReadonlyMap<string, Review>,
  edits: ReadonlyMap<string, SubgraphMigrationFile>,
) {
  const excluded = new Set<string>();
  const sources: LegacyIndexSource[] = [];
  for (const [path, { mapping }] of reviews) {
    excluded.add(mapping.candidate);
    if (mapping.fixtures) excluded.add(mapping.fixtures);
    const source = inventory.sources.find((item) => item.source === path);
    if (!source) {
      problem(
        report,
        "No legacy definition matches this mapping.",
        "Map each discovered legacy subgraph once.",
        path,
      );
    } else if (
      mapping.fields.some(
        (field) =>
          !source.fields.some((entry) => field.coordinate === entry.coordinate),
      )
    ) {
      problem(
        report,
        "A mapped coordinate is absent from the previous schema.",
        "Use the previous container and field name.",
        path,
      );
    }
  }
  for (const source of inventory.sources) {
    excluded.add(source.source);
    if (
      source.declarationsOnly &&
      edits.has(source.source.slice(2)) &&
      !reviews.has(source.source)
    )
      continue;
    sources.push(source);
    const selected =
      !options.dirs.length || options.dirs.includes(directoryOf(source) ?? "");
    inspectFields(report, source, reviews.get(source.source), selected);
  }
  reviewExports(inventory, undefined, report, edits);
  for (const source of sources)
    checkConsumers(
      report,
      inventory.files,
      source,
      reviews.get(source.source),
      excluded,
    );
  report.fields.sort(
    (a, b) =>
      compare(a.source, b.source) || compare(a.coordinate, b.coordinate),
  );
  report.inventory.tables = [
    ...new Set(
      report.fields.flatMap((field) => (field.table ? [field.table] : [])),
    ),
  ].sort();
  report.inventory.operations.sort();
  report.inventory.workflows.sort();
  return sources;
}

function selectedOrdinary(
  options: MigrateSubgraphsOptions,
  inventory: Inventory,
) {
  if (
    !options.dirs.length ||
    options.indexMappings !== undefined ||
    !inventory.sources.length
  )
    return false;
  const contents = subgraphDirContents(join(options.projectDir, "subgraphs"));
  return options.dirs.every(
    (name) =>
      contents.some(
        (item) =>
          item.dirName === name && item.content.kind !== "index-subgraph",
      ) && !inventory.sources.some((source) => directoryOf(source) === name),
  );
}

async function ordinaryChanges(
  dir: string,
  files: Files,
  options: MigrateSubgraphsOptions,
  report: MigrationReport,
  ordinary: Ordinary,
) {
  const changes: SubgraphMigrationFile[] = [];
  const contents = subgraphDirContents(join(dir, "subgraphs"));
  const dirs = options.dirs.length
    ? options.dirs
    : contents
        .filter((item) => item.content.kind === "legacy-class")
        .map((item) => item.dirName);
  if (!dirs.length) return changes;
  let diagnostic = "";
  const code = await ordinary({
    ...options,
    projectDir: dir,
    dirs,
    dryRun: false,
    out: (text) => {
      diagnostic += text;
    },
  });
  if (code) {
    problem(
      report,
      diagnostic.replaceAll(dir, ".").trim(),
      "Resolve the reported subgraph migration problems before applying.",
      "./subgraphs/index.ts",
    );
    return changes;
  }
  const after = readPackage(dir);
  for (const path of new Set([...files.keys(), ...after.keys()])) {
    if (!path.startsWith("subgraphs/")) continue;
    const before = files.get(path) ?? null;
    const next = after.get(path) ?? null;
    if (before !== next) changes.push({ path, before, after: next });
  }
  return changes;
}

async function prepare(
  options: MigrateSubgraphsOptions,
  report: MigrationReport,
  inventory: Inventory,
  previews: readonly SavedPreview[],
  ordinary: Ordinary,
  diff: Diff,
) {
  const { files, compiled } = inventory;
  const ordinaryOnly = selectedOrdinary(options, inventory);
  const sources = ordinaryOnly ? [] : inventory.sources;
  const { projectDir } = options;
  report.inventory.compiled = [
    ...new Set(compiled.map((item) => item.source)),
  ].sort();
  const { reviews, edits, mappingPath, against } = readReview(
    projectDir,
    inventory,
    options.indexMappings,
  );
  const changes: SubgraphMigrationFile[] = [];
  let signatures: [string, string][] = [];
  let definitions: LegacyIndexSource[] = [];
  if (sources.length) {
    report.parity = {
      schema: "unverified",
      operations: "unverified",
      schemas: [],
      cases: [],
    };
    definitions = inspectUnit(options, inventory, report, reviews, edits);
    for (const edit of edits.values())
      if (edit.before !== edit.after) changes.push(edit);
    if (!definitions.length) {
      problem(
        report,
        "No previous query definition can be verified.",
        "Provide the authoritative subgraph sources and a reviewed mapping.",
      );
    }
  } else if (
    !ordinaryOnly &&
    compiled.length &&
    (!reviews.size ||
      [...edits.values()].some((edit) => edit.before !== edit.after))
  ) {
    for (const source of compiled) {
      inspectFields(report, source);
      const field = report.fields.find(
        (field) => field.source === source.source,
      )!;
      block(
        report,
        field,
        ["source"],
        "A compiled package still refers to a removed index API.",
        "Migrate its source and validate a new build from the package owner.",
        true,
      );
    }
  } else {
    for (const edit of edits.values()) {
      if (edit.before !== edit.after)
        problem(
          report,
          "The package has no retired definition to migrate, but its reviewed replacement differs.",
          "Review the current exports and candidates. A repeat is unchanged only when the reviewed files are already in place.",
          "./" + edit.path,
        );
    }
  }
  if (definitions.length && !report.diagnostics.length) {
    const outdated = outdatedDependency(
      projectDir,
      "@powerhousedao/reactor-api",
    );
    if (outdated)
      problem(
        report,
        outdated,
        "Install the current reactor-api before verifying the package.",
      );
    const staged = inventoryOf(applyToFiles(files, changes), true);
    reviewExports(inventory, staged, report, edits);
    for (const source of staged.sources) {
      problem(
        report,
        "A retired reference remains in the staged package at line " +
          source.line +
          ".",
        "Replace the remaining helper import, declaration or export in the reviewed changes.",
        source.source,
      );
    }
  }
  if (!report.diagnostics.length) {
    const staged = applyToFiles(files, changes);
    if (ordinaryOnly) {
      for (const source of inventory.sources)
        staged.delete(source.source.slice(2));
    }
    await inStagedPackage(projectDir, staged, async (dir) => {
      const ordinaryEdits = await ordinaryChanges(
        dir,
        staged,
        options,
        report,
        ordinary,
      );
      changes.push(...ordinaryEdits);
      if (report.diagnostics.length || !report.parity) return;
      signatures = await verifyCandidates(
        dir,
        projectDir,
        against,
        definitions,
        reviews,
        changes,
        report,
        report.parity,
      );
    });
  }
  changes.sort((a, b) => compare(a.path, b.path));
  assertChangesWritable(projectDir, changes);
  report.diff = changes.map(diff).join("");
  report.planDigest = reviewedDigest(
    files,
    [
      mappingPath,
      signatures,
      report.comparison,
      changes.map(({ path, after }) => [
        path,
        after === null ? null : hash(after),
      ]),
      report.parity,
    ],
    options.expectPlan,
    previews,
  );
  return changes;
}

function decide(
  options: MigrateSubgraphsOptions,
  report: MigrationReport,
  files: Files,
  changes: readonly SubgraphMigrationFile[],
) {
  if (
    report.diagnostics.length ||
    report.fields.some((field) => field.missingProof.length) ||
    (report.parity &&
      (report.parity.schema !== "passed" ||
        report.parity.operations !== "passed"))
  ) {
    return "blocked";
  }
  if (changes.length === 0) return "unchanged";
  if (options.dryRun) return "ready";
  if (
    (options.json || options.expectPlan !== undefined) &&
    options.expectPlan !== report.planDigest
  ) {
    problem(
      report,
      options.expectPlan === undefined
        ? "A managed apply requires --expect-plan."
        : "The migration plan changed.",
      "Review a new ph migrate --subgraphs --dry-run --json report, then pass its ready planDigest with --expect-plan. Save both reports outside the package. A shell can create the redirected output file before the CLI checks the project.",
    );
    return "blocked";
  }
  commitMigration(options.projectDir, files, changes, report.planDigest);
  for (const field of report.fields)
    if (field.status === "convertible") field.status = "converted";
  return "applied";
}

export async function migrateIndexes(
  options: MigrateSubgraphsOptions,
  ordinary: Ordinary,
  diff: Diff,
): Promise<0 | 1 | 2> {
  const report = newReport(options.dryRun);
  const out =
    options.out ?? ((text: string) => void process.stdout.write(text));
  try {
    recoverMigration(options.projectDir, options);
    const linked: string[] = [];
    const previews: SavedPreview[] = [];
    const inventory = inventoryOf(
      readPackage(
        options.projectDir,
        (path) => linked.push(path),
        (preview) => previews.push(preview),
      ),
    );
    if (
      !options.json &&
      options.indexMappings === undefined &&
      options.expectPlan === undefined &&
      !inventory.sources.length &&
      !inventory.compiled.length &&
      !linked.length
    )
      return ordinary(options);
    for (const path of linked.sort()) {
      problem(
        report,
        "Cannot inventory a symbolic link without following it.",
        "Replace the link with a regular package file or directory and run the preview again.",
        "./" + path,
      );
    }
    report.planDigest = inputsDigest(inventory.files);
    const manifest: unknown = JSON.parse(
      inventory.files.get("package.json") ?? "null",
    );
    if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
      throw new Error(
        "Run the migration from a package root with a readable package.json.",
      );
    }
    const changes = await prepare(
      options,
      report,
      inventory,
      previews,
      ordinary,
      diff,
    );
    report.status = decide(options, report, inventory.files, changes);
  } catch (error) {
    const conflict = error instanceof MigrationConflict;
    report.status = conflict ? "blocked" : "failed";
    if (!report.planDigest) report.planDigest = hash("");
    problem(
      report,
      errorText(error).replaceAll(options.projectDir, "."),
      error instanceof MigrationLoadError
        ? error.repair
        : conflict
          ? "Inspect the interrupted migration and current source before retrying."
          : "Check package files, permissions, dependencies and the formatVersion 1 review inputs.",
      "./package.json",
      !conflict,
    );
  }
  out(options.json ? JSON.stringify(report) + "\n" : renderMigration(report));
  return report.status === "failed" ? 2 : report.status === "blocked" ? 1 : 0;
}
