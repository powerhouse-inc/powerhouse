import type { DefinitionPath } from "@powerhousedao/shared/document-model";
import {
  canonicalJson,
  snapshotArray,
  snapshotRecord,
} from "@powerhousedao/shared/definition/kernel";
import {
  IndexQueryError,
  ModelIndexError,
  evaluatePackageIndex,
  projectIndexSource,
  type IndexContribution,
  type IndexDependency,
  type IndexProjection,
  type IndexSourceDocument,
  type ModelIndexOptions,
  type NormalizedIndexQuery,
  type PackagePlan,
} from "@powerhousedao/shared/definition/internal";

type Scope = "global" | "local" | "header" | "document";
export interface IndexPreviewGrant {
  readonly id: string;
  readonly branch: string;
  readonly scopes: readonly Scope[];
  readonly paths?: readonly (readonly string[])[];
}
export interface IndexPreviewMembership {
  readonly driveId: string;
  readonly branch: string;
  readonly parentFolder: string | null;
  readonly kind: "file" | "folder";
  readonly id: string;
}
export interface PackageIndexFixture {
  readonly sources: Readonly<Record<string, readonly IndexSourceDocument[]>>;
  readonly membership: readonly IndexPreviewMembership[];
  readonly grants: {
    readonly subject: string;
    readonly drives: readonly string[];
    readonly documents: readonly IndexPreviewGrant[];
    readonly audiences?: readonly string[];
  };
}
type Skipped = IndexProjection["skipped"][number];
type Location = {
  readonly document: IndexSourceDocument;
  readonly path: DefinitionPath;
};
type Edge = IndexPreviewMembership;

function invalid(path: DefinitionPath, message: string): never {
  throw new ModelIndexError("INPUT", message, path);
}

export function record(
  input: unknown,
  path: DefinitionPath,
  keys?: readonly string[],
) {
  const parsed = snapshotRecord(input, keys, path);
  if (!parsed.ok)
    invalid(
      parsed.path,
      `Expected a plain record of fixture values (${parsed.reason}).`,
    );
  return parsed.value;
}

function members(input: unknown, path: DefinitionPath): readonly unknown[] {
  const parsed = snapshotArray(input, path);
  if (!parsed.ok)
    invalid(parsed.path, "Expected a complete array of fixture values.");
  return parsed.value;
}

function text(input: unknown, path: DefinitionPath): string {
  if (typeof input !== "string" || !input.trim() || input.includes("\0"))
    invalid(path, "Expected a nonempty fixture name.");
  return input;
}

function names(input: unknown, path: DefinitionPath): string[] {
  return members(input, path).map((value, i) => text(value, [...path, i]));
}

export function documentFixture(
  input: unknown,
  path: DefinitionPath = [],
): IndexSourceDocument {
  const { header, state } = record(input, path);
  const h = record(header, [...path, "header"]);
  text(h.id, [...path, "header", "id"]);
  text(h.branch, [...path, "header", "branch"]);
  if (h.documentType !== undefined)
    text(h.documentType, [...path, "header", "documentType"]);
  const document = record(state, [...path, "state"]).document;
  const version = record(document, [...path, "state", "document"]).version;
  if (
    typeof version !== "number" ||
    !Number.isSafeInteger(version) ||
    version < 0
  )
    invalid(
      [...path, "state", "document", "version"],
      "Supply an explicit document version.",
    );
  return input as IndexSourceDocument;
}

function identity(branch: string, id: string): string {
  return JSON.stringify([branch, id]);
}

function readDocuments(plan: PackagePlan, input: unknown) {
  const aliases = Object.keys(plan.sources);
  const sources = record(input, ["sources"], aliases);
  const documents = new Map<string, string>();
  const entries = new Map<string, Location[]>();
  for (const alias of aliases) {
    const nodes = members(sources[alias], ["sources", alias]);
    const binding = plan.dependencies.find((d) => d.alias === alias)!;
    const seen = new Set<string>();
    entries.set(
      alias,
      nodes.map((item, i) => {
        const path = ["sources", alias, i];
        if (binding.kind === "drive-folder")
          invalid(
            path,
            "Supply structural folders through membership, with an empty source list.",
          );
        const document = documentFixture(item, path);
        const { id, branch, documentType } = document.header;
        if (documentType !== undefined && documentType !== binding.documentType)
          invalid(
            [...path, "header", "documentType"],
            "The document type differs from the source alias.",
          );
        const key = identity(branch, id);
        const snapshot = canonicalJson({
          ...document,
          header: { ...document.header, documentType: binding.documentType },
        });
        if (
          seen.has(key) ||
          (documents.has(key) && documents.get(key) !== snapshot)
        )
          invalid(
            path,
            "Use one coherent fixture for each shared document and branch.",
          );
        documents.set(key, snapshot);
        seen.add(key);
        return { document, path };
      }),
    );
  }
  return { documents, entries };
}

function readGrants(input: unknown, documents: ReadonlyMap<string, string>) {
  const grant = record(
    input,
    ["grants"],
    ["subject", "drives", "documents", "audiences"],
  );
  text(grant.subject, ["grants", "subject"]);
  function distinct(values: unknown, name: string) {
    const supplied = names(values, ["grants", name]);
    const unique = new Set(supplied);
    if (unique.size !== supplied.length)
      invalid(["grants", name], "Duplicate grants are ambiguous.");
    return unique;
  }
  const drives = distinct(grant.drives, "drives");
  const audiences = distinct(
    grant.audiences === undefined ? [] : grant.audiences,
    "audiences",
  );
  const permissions = new Map<
    string,
    { scopes: Set<string>; paths?: Set<string> }
  >();
  for (const [i, value] of members(grant.documents, [
    "grants",
    "documents",
  ]).entries()) {
    const path = ["grants", "documents", i];
    const item = record(value, path, ["id", "branch", "scopes", "paths"]);
    const key = identity(
      text(item.branch, [...path, "branch"]),
      text(item.id, [...path, "id"]),
    );
    if (!documents.has(key) || permissions.has(key))
      invalid(path, "Expected one grant per known document and branch.");
    const scopes = names(item.scopes, [...path, "scopes"]);
    if (
      scopes.some(
        (s) => !["global", "local", "header", "document"].includes(s),
      ) ||
      new Set(scopes).size !== scopes.length
    )
      invalid([...path, "scopes"], "Unknown or duplicate scope.");
    const paths =
      item.paths === undefined
        ? undefined
        : new Set(
            members(item.paths, [...path, "paths"]).map((raw, j) => {
              const segments = names(raw, [...path, "paths", j]);
              if (
                !segments.length ||
                !["state", "header"].includes(segments[0]) ||
                (segments[0] === "state" &&
                  !["global", "local", "document"].includes(segments[1])) ||
                segments.some(
                  (segment) => !/^[_A-Za-z][_A-Za-z0-9]*$/u.test(segment),
                )
              )
                invalid(
                  [...path, "paths", j],
                  "A grant requires exact document descriptor paths.",
                );
              return canonicalJson(segments);
            }),
          );
    permissions.set(key, { scopes: new Set(scopes), paths });
  }
  function permits(key: string, dependency: IndexDependency): boolean {
    const permission = permissions.get(key);
    return (
      !!permission &&
      dependency.paths.every(
        (path) =>
          (path[0] === "header"
            ? path[1] === "id" ||
              path[1] === "branch" ||
              permission.scopes.has("header")
            : path[1] === "document" || permission.scopes.has(path[1])) &&
          (!permission.paths || permission.paths.has(canonicalJson(path))),
      )
    );
  }
  return { drives, audiences, permits };
}

function membership(input: unknown, documents: ReadonlyMap<string, string>) {
  const byParent = new Map<string, Edge[]>();
  const folders = new Set<string>();
  const key = (drive: string, branch: string, folder: string | null) =>
    JSON.stringify([drive, branch, folder]);
  const edges = members(input, ["membership"]).map((value, i) => {
    const path = ["membership", i];
    const item = record(value, path, [
      "id",
      "branch",
      "parentFolder",
      "kind",
      "driveId",
    ]);
    const id = text(item.id, [...path, "id"]);
    const branch = text(item.branch, [...path, "branch"]);
    const driveId = text(item.driveId, [...path, "driveId"]);
    const parentFolder =
      item.parentFolder === null
        ? null
        : text(item.parentFolder, [...path, "parentFolder"]);
    const kind = item.kind;
    if (kind !== "file" && kind !== "folder")
      invalid([...path, "kind"], "Use file or folder membership.");
    if (kind === "folder") folders.add(key(driveId, branch, id));
    else if (!documents.has(identity(branch, id)))
      invalid(
        [...path, "id"],
        "A file edge must point to a document in the fixture.",
      );
    const parent = key(driveId, branch, parentFolder);
    const edge: Edge = { id, branch, driveId, kind, parentFolder };
    const siblings = byParent.get(parent);
    if (siblings) siblings.push(edge);
    else byParent.set(parent, [edge]);
    return edge;
  });
  for (const [i, edge] of edges.entries()) {
    if (
      edge.parentFolder !== null &&
      !folders.has(key(edge.driveId, edge.branch, edge.parentFolder))
    )
      invalid(
        ["membership", i, "parentFolder"],
        "The parent folder cannot be resolved within this drive and branch.",
      );
  }
  function visit(
    drive: string,
    branch: string,
    folder: string | null,
    recursive: boolean,
  ) {
    const files = new Set<string>();
    const nodes = new Set<string>();
    const queue = [folder];
    for (let i = 0; i < queue.length; i++) {
      for (const child of byParent.get(key(drive, branch, queue[i])) ?? []) {
        if (child.kind === "file") files.add(child.id);
        else if (child.id !== folder && !nodes.has(child.id)) {
          nodes.add(child.id);
          if (recursive) queue.push(child.id);
        }
      }
    }
    return { files, nodes, drive };
  }
  return visit;
}

function containers(
  plan: PackagePlan,
  query: NormalizedIndexQuery,
  drives: ReadonlySet<string>,
  visit: ReturnType<typeof membership>,
) {
  const scopes = new Map<string, ReturnType<typeof visit>>();
  const access = plan.access;
  if (access?.scope !== "drive") return scopes;
  const resolved = new Map<string, ReturnType<typeof visit>>();
  function scope(drive: string, folder: string | null) {
    const key = JSON.stringify([drive, folder]);
    const existing = resolved.get(key);
    if (existing) return existing;
    if (
      !drives.has(drive) ||
      (folder !== null &&
        !visit(drive, query.branch, null, true).nodes.has(folder))
    )
      throw new IndexQueryError("INDEX_DENIED");
    const result = visit(
      drive,
      query.branch,
      folder,
      access?.traversal === "descendants",
    );
    resolved.set(key, result);
    return result;
  }
  const folders: Readonly<Partial<Record<string, string>>> = query.containers;
  const primary = scope(query.containers.driveId, folders.folderId ?? null);
  for (const alias of Object.keys(plan.sources)) {
    const override = access.sources?.[alias];
    scopes.set(
      alias,
      override
        ? scope(
            query.containers[override.drive],
            override.folder ? (folders[override.folder] ?? null) : null,
          )
        : primary,
    );
  }
  return scopes;
}

export async function previewPackage(
  plan: PackagePlan,
  input: unknown,
  request: NormalizedIndexQuery,
  options: ModelIndexOptions,
): Promise<IndexProjection> {
  const fixture = record(input, [], ["sources", "membership", "grants"]);
  const { documents, entries } = readDocuments(plan, fixture.sources);
  const visit = membership(fixture.membership, documents);
  const grants = readGrants(fixture.grants, documents);
  for (const audience of [
    plan.access?.audience,
    ...plan.dependencies.flatMap((d) => d.audiences ?? []),
  ]) {
    if (audience && !grants.audiences.has(audience))
      throw new IndexQueryError("INDEX_DENIED");
  }
  const scopes = containers(plan, request, grants.drives, visit);
  const projected: Record<string, IndexContribution[]> = {};
  const skipped: Skipped[] = [];
  for (const [alias, documents] of entries) {
    const partition = scopes.get(alias);
    const dependencies = plan.dependencies.filter((d) => d.alias === alias);
    const rows: IndexContribution[] = [];
    projected[alias] = rows;
    if (dependencies[0].kind === "drive-folder") {
      if (!partition) throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
      for (const nodeId of partition.nodes)
        rows.push({
          documentId: partition.drive,
          branch: request.branch,
          columns: { nodeId },
        });
      continue;
    }
    for (const { document, path } of documents) {
      options.signal?.throwIfAborted();
      const { id, branch } = document.header;
      const dependency = dependencies.find(
        (d) => d.version === (document.state.document.version || 1),
      );
      if (!dependency) {
        skipped.push({ path, reason: "outside-version" });
        continue;
      }
      if (
        branch !== request.branch ||
        !grants.permits(identity(branch, id), dependency)
      ) {
        skipped.push({ path, reason: "filtered-source" });
        continue;
      }
      if (partition && !partition.files.has(id)) {
        skipped.push({ path, reason: "outside-container" });
        continue;
      }
      try {
        const before = skipped.length;
        const source = await projectIndexSource(plan, alias, document, {
          ...options,
          onSkipped(items) {
            for (const item of items)
              skipped.push({ ...item, path: [...path, ...item.path] });
          },
        });
        if (!source.length && skipped.length === before)
          skipped.push({ path, reason: "no-match" });
        for (const row of source) rows.push(row);
      } catch (error) {
        if (error instanceof ModelIndexError)
          throw new ModelIndexError(
            error.issue,
            error.message,
            [...path, ...error.path],
            error.relatedPaths.map((p) => [...path, ...p]),
          );
        throw error;
      }
    }
  }
  const entriesOut = evaluatePackageIndex(plan, projected, {
    ...request,
    failOnProjectionError: true,
  });
  if (!entriesOut.length && !skipped.length)
    skipped.push({ path: ["sources"], reason: "no-match" });
  return {
    entries:
      request.direction === "asc" ? [...entriesOut] : [...entriesOut].reverse(),
    skipped,
  };
}
