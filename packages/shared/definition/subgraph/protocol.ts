import type {
  DefinitionDiagnostic,
  SubgraphDefinition,
} from "../../document-model/index.js";
import { verifyIndexDigest } from "../compiler/indexes/contract.js";
import { canonicalDigest, canonicalJson } from "../kernel/primitives.js";
import { indexPublicationResult } from "../compiler/indexes/signature.js";
import type { SubgraphIndexBinding } from "./types.js";

/**
 * The static member that marks a `Subgraph` class.
 * `Symbol.for` makes it the same key in every copy of the package; the
 * protocol's `version` says which contract the class speaks.
 */
export const SUBGRAPH_PROTOCOL: unique symbol = Symbol.for(
  "powerhouse.subgraph.protocol",
);

/**
 * What a `Subgraph` class serves. `name` is
 * absent on a base class that declares no `subgraphName`.
 */
export type SubgraphDescription = {
  readonly name?: string;
  readonly definition?: SubgraphDefinition;
  readonly diagnostics: readonly DefinitionDiagnostic[];
};

/**
 * The contract a `Subgraph` class exposes under
 * `SUBGRAPH_PROTOCOL`. Both methods run in the copy that defined the class.
 */
export type SubgraphProtocol = {
  describe(): SubgraphDescription;
  validate(
    instance: unknown,
  ): { readonly ok: true } | { readonly ok: false; readonly message: string };
} & (
  | { readonly version: 1 }
  | {
      readonly version: 2;
      indexBindings(): ReadonlyMap<string, SubgraphIndexBinding>;
    }
);

/**
 * @experimental How a host treats a subgraph export. `unsupported` covers a
 * protocol of another version and a malformed one, and carries the version
 * it read.
 */
export type SubgraphProtocolRead =
  | { readonly kind: "absent" }
  | { readonly kind: "supported"; readonly protocol: SubgraphProtocol }
  | { readonly kind: "unsupported"; readonly version: unknown };

/**
 * @experimental Reads the protocol of a subgraph export. It reads only the
 * static `SUBGRAPH_PROTOCOL` member of a function: it never constructs the
 * class or calls the protocol.
 */
export function readSubgraphProtocol(value: unknown): SubgraphProtocolRead {
  if (typeof value !== "function") return { kind: "absent" };
  const protocol: unknown = (value as { [SUBGRAPH_PROTOCOL]?: unknown })[
    SUBGRAPH_PROTOCOL
  ];
  const parent = Object.getPrototypeOf(value) as object | null;
  if (
    parent &&
    Object.hasOwn(value, SUBGRAPH_PROTOCOL) &&
    SUBGRAPH_PROTOCOL in parent
  ) {
    return { kind: "unsupported", version: undefined };
  }
  if (protocol === undefined) return { kind: "absent" };
  if (protocol === null || typeof protocol !== "object") {
    return { kind: "unsupported", version: undefined };
  }
  const candidate = protocol as Record<string, unknown>;
  if (
    (candidate.version === 1 ||
      (candidate.version === 2 &&
        typeof candidate.indexBindings === "function")) &&
    typeof candidate.describe === "function" &&
    typeof candidate.validate === "function"
  ) {
    return { kind: "supported", protocol: protocol as SubgraphProtocol };
  }
  return { kind: "unsupported", version: candidate.version };
}

/** Check both halves of the protocol, including when a package brings its own copy. */
export function verifySubgraphPublication(
  protocol: SubgraphProtocol,
  definition: SubgraphDefinition,
): boolean {
  if (definition.schemaKind !== "typed")
    return protocol.version === 1 && definition.formatVersion === 1;
  try {
    const { publicationSignature, ...description } = definition;
    const { entries, indexBindings } = description;
    if (protocol.version === 1) {
      return (
        definition.formatVersion === 1 &&
        !publicationSignature &&
        !indexBindings &&
        entries.every((entry) => entry.access.kind === "manual")
      );
    }
    if (
      definition.formatVersion !== 2 ||
      !indexBindings ||
      !publicationSignature ||
      canonicalDigest(description) !== publicationSignature
    )
      return false;
    const supplied = protocol.indexBindings();
    const checked = new Set<string>();
    for (const entry of entries) {
      if (entry.access.kind !== "index") continue;
      if (entry.kind !== "query" && entry.kind !== "computed-field")
        return false;
      const coordinate =
        (entry.kind === "query" ? "Query" : entry.typeName) +
        "." +
        entry.fieldName;
      const binding = supplied.get(coordinate);
      const declared = indexBindings[coordinate];
      if (
        checked.has(coordinate) ||
        entry.access.binding !== coordinate ||
        !binding ||
        !Object.hasOwn(indexBindings, coordinate) ||
        declared.role !== entry.access.role ||
        declared.typeName + "." + declared.fieldName !== coordinate ||
        canonicalJson(binding.definition) !== canonicalJson(declared)
      )
        return false;
      checked.add(coordinate);
      const handle = binding.handle;
      if (declared.role !== "data") {
        if (handle || binding.row) return false;
        continue;
      }
      if (
        !handle ||
        handle.scope !== "global" ||
        !verifyIndexDigest(handle) ||
        declared.planDigest !== handle.planDigest ||
        canonicalJson(declared.result) !==
          canonicalJson(indexPublicationResult(handle)) ||
        !!declared.list !== !!binding.row
      )
        return false;
      if (
        declared.list &&
        canonicalDigest(declared.list.projection) !== declared.list.mapper
      )
        return false;
    }
    return (
      checked.size !== 0 &&
      checked.size === supplied.size &&
      checked.size === Object.keys(indexBindings).length
    );
  } catch {
    return false;
  }
}
