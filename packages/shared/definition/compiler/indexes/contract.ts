import { canonicalDigest, canonicalJson } from "../../kernel/primitives.js";

export type IndexScalar = string | number | boolean | null;
export type IndexPath = readonly string[];
export type IndexIdentity = string | readonly string[];
export type IndexId =
  | readonly [string, number, string]
  | readonly [string, string];
export type IndexMode =
  | "document"
  | "set"
  | "item"
  | "row"
  | "group"
  | "distinct"
  | "union";
export type IndexKind = "ordered" | "text" | "spatial" | "vector" | "hybrid";
export interface IndexAccess {
  readonly audience?: string;
  readonly scope?: "drive";
  readonly require?: "read";
  readonly traversal?: "direct" | "descendants";
  readonly sources?: Readonly<
    Record<string, { readonly drive: string; readonly folder?: string }>
  >;
}
export interface IndexOrder {
  readonly direction?: "asc" | "desc";
  readonly nulls?: "first" | "last" | "skip";
  readonly enumOrder?: readonly string[];
}
export interface IndexField {
  readonly type: string;
  readonly codec: string;
  readonly nullable: boolean;
  readonly enumValues?: readonly string[];
  readonly enumOrder?: readonly string[];
  readonly scale?: number;
  readonly precision?: number;
}
export interface IndexKeyField extends IndexField {
  readonly name?: string;
  readonly direction: "asc" | "desc";
  readonly nulls: "skip" | "first" | "last";
}
export interface IndexDependency {
  readonly alias: string;
  readonly documentType: string;
  readonly version: number;
  readonly paths: readonly IndexPath[];
  readonly kind?: "document" | "drive-folder" | "operations" | "external";
  readonly audiences?: readonly string[];
  readonly index?: { readonly name: string; readonly planDigest: string };
}
export interface IndexRestriction {
  readonly documentType: string;
  readonly version: number;
  readonly deny: readonly IndexPath[];
}
export interface IndexHit<
  Key extends readonly IndexScalar[] = readonly IndexScalar[],
> {
  readonly key: Key;
  readonly documentId?: string;
  readonly branch?: string;
  readonly itemId?: IndexIdentity;
  readonly value?: Readonly<Record<string, unknown>>;
  readonly arm?: number;
  readonly score?: number;
  readonly distance?: number;
}
export interface IndexSourceDocument {
  readonly header: {
    readonly id: string;
    readonly branch: string;
    readonly documentType?: string;
    readonly createdAtUtcIso?: string;
    readonly slug?: string | null;
    readonly name?: string;
  };
  readonly state: {
    readonly document: { readonly version?: number | null };
    readonly global?: unknown;
    readonly local?: unknown;
  };
}
export interface IndexProjection {
  readonly entries: readonly IndexHit[];
  readonly skipped: readonly {
    readonly path: readonly (string | number)[];
    readonly reason: string;
  }[];
}
export interface IndexContribution {
  readonly documentId: string;
  readonly branch: string;
  readonly itemId?: IndexIdentity;
  readonly columns: Readonly<Record<string, unknown>>;
}
export interface IndexParameter extends IndexField {
  readonly required: boolean;
  readonly default?: IndexScalar | readonly IndexScalar[];
  readonly maxItems?: number;
}
export interface IndexHandle<
  Hit extends IndexHit = IndexHit,
  Args extends object = object,
> {
  readonly formatVersion: 1;
  readonly name: string;
  readonly planDigest: string;
  readonly source: "model" | "package";
  readonly kind: IndexKind;
  readonly mode: IndexMode;
  readonly key: readonly IndexKeyField[];
  readonly include: Readonly<Record<string, IndexField>>;
  readonly itemId?: IndexField | readonly IndexField[];
  readonly scope: "global" | "local";
  readonly dependencies: readonly IndexDependency[];
  readonly documentType?: string;
  readonly version?: number;
  readonly packageName?: string;
  readonly access?: IndexAccess;
  readonly parameters?: Readonly<Record<string, IndexParameter>>;
  readonly requiresComplete?: boolean;
  readonly requiresStrict?: boolean;
  readonly arms?: readonly {
    readonly mode: "row" | "group" | "distinct" | "folder";
    readonly alias?: string;
    readonly itemId?: IndexField | readonly IndexField[];
  }[];
  readonly limits?: Readonly<Record<string, number>>;
  readonly __types?: { readonly hit: Hit; readonly args: Args };
}
export type IndexHitOf<H extends IndexHandle> = NonNullable<
  H["__types"]
>["hit"];
export type IndexArgsOf<H extends IndexHandle> = NonNullable<
  H["__types"]
>["args"];
export type IndexKeyOf<H extends IndexHandle> = IndexHitOf<H>["key"];
type FolderSlot<S> = S extends { readonly folder: infer F extends string }
  ? F
  : never;
export type IndexAccessArgs<A> = A extends { scope: "drive" }
  ? { driveId: string; folderId?: string } & (A extends { sources: infer S }
      ? {
          [
            Slot in S[keyof S] extends { drive: infer D extends string }
              ? D
              : never
          ]: string;
        } & { [Slot in FolderSlot<S[keyof S]>]?: string }
      : object)
  : object;
export function indexId(handle: IndexHandle, packageName?: string): IndexId {
  if (handle.source === "model" && handle.documentType && handle.version) {
    return [handle.documentType, handle.version, handle.name];
  }
  const owner = handle.packageName ?? packageName;
  if (handle.source !== "package" || !owner)
    throw new TypeError("Index has no declaring package or model");
  return [owner, handle.name];
}

export function immutableIndexData<T>(input: T): T {
  return freezeTree(JSON.parse(canonicalJson(input)) as T);
}

function freezeTree<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const member of Object.values(value)) freezeTree(member);
    Object.freeze(value);
  }
  return value;
}

export function sealIndexPlan<const T extends Omit<IndexHandle, "planDigest">>(
  definition: T,
): T & { readonly planDigest: string } {
  const copy = JSON.parse(canonicalJson(definition)) as T;
  return freezeTree({ ...copy, planDigest: planDigestOf(copy) });
}

function planDigestOf(value: Record<string, unknown>) {
  const { planDigest: _, ...definition } = value;
  if (definition.source === "package") delete definition.packageName;
  return canonicalDigest(definition);
}

export function verifyIndexDigest(value: unknown): boolean {
  try {
    const copy: unknown = JSON.parse(canonicalJson(value));
    if (
      !copy ||
      typeof copy !== "object" ||
      Array.isArray(copy) ||
      !("planDigest" in copy)
    )
      return false;
    const { planDigest, ...definition } = copy;
    return (
      typeof planDigest === "string" && planDigest === planDigestOf(definition)
    );
  } catch {
    return false;
  }
}

export function bindPackageIndex<H extends IndexHandle>(
  packageName: string,
  handle: H,
): H & { readonly packageName: string } {
  if (
    !packageName ||
    packageName.trim() !== packageName ||
    !verifyIndexDigest(handle) ||
    handle.source !== "package" ||
    (handle.packageName !== undefined && handle.packageName !== packageName)
  ) {
    throw new TypeError("The index does not belong to this package");
  }
  return freezeTree({ ...handle, packageName });
}
