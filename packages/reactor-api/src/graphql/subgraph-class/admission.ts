import { coordinateSignatures } from "../indexes/coordinate.js";
import type { IndexPublication } from "../indexes/request.js";
import {
  readSubgraphProtocol,
  verifySubgraphPublication,
  type SubgraphIndexBinding,
} from "document-model";
import { print, type DocumentNode } from "graphql";
import { compileSubgraphClass, reasonOf } from "./compile.js";
import { SubgraphError } from "./errors.js";
import type { Subgraph } from "./subgraph.js";

/**
 * When the host checks a subgraph: its class before construction, its
 * instance after construction, and its instance after `onSetup`.
 */
export type SubgraphCheckPhase = "registration" | "construction" | "setup";

export function rejectRetiredSubgraph(candidate: unknown): void {
  if (
    typeof candidate === "function" &&
    Symbol.for("powerhouse.subgraph.index") in candidate
  ) {
    throw new SubgraphError(
      "PH-INDEX-MIGRATION-REQUIRED: replace " +
        candidate.name +
        " with Subgraph.getSchema and schema.indexQueries. Run ph migrate --subgraphs --dry-run --json before rebuilding the package.",
    );
  }
}

/**
 * Refuses a `Subgraph` class that the host must not serve, by throwing a
 * `SubgraphError`. `target` is the class at registration and the
 * instance after it. A schema-first class, its instances and plain objects
 * return at once.
 *
 * The protocol runs in the copy of reactor-api that defined the class, so a
 * class from another copy is described and validated by its own copy.
 */
export function checkSubgraphClass(
  target: unknown,
  phase: SubgraphCheckPhase,
): IndexPublication | undefined {
  const cls: unknown =
    phase === "registration"
      ? target
      : target == null
        ? undefined
        : (Object.getPrototypeOf(target) as object | null)?.constructor;
  rejectRetiredSubgraph(cls);
  const read = readSubgraphProtocol(cls);
  if (read.kind === "absent") return;
  const label = (cls as { name?: unknown }).name;
  if (read.kind === "unsupported") {
    const spoken =
      read.version === 1 || read.version === 2
        ? `a malformed subgraph protocol version ${read.version}`
        : `subgraph protocol version ${String(read.version)}`;
    throw new SubgraphError(
      `Refusing ${String(label)}: it speaks ${spoken}, but this host supports versions 1 and 2`,
    );
  }
  const { name, diagnostics, definition } = read.protocol.describe();
  if (phase === "registration") {
    const reason =
      name === undefined
        ? `${String(label)} has no static subgraphName`
        : reasonOf(diagnostics);
    if (reason !== "") {
      throw new SubgraphError(`Refusing ${String(label)}: ${reason}`);
    }
  } else {
    const result = read.protocol.validate(target);
    if (!result.ok) {
      throw new SubgraphError(
        `Refusing ${String(label)} after ${phase === "setup" ? "onSetup" : "construction"}: ${result.message}`,
      );
    }
  }
  const invalid = () =>
    new SubgraphError(
      "PH-DM-INDEX-PUBLICATION: invalid or downgraded bindings on " +
        String(label),
    );
  if (definition && !verifySubgraphPublication(read.protocol, definition))
    throw invalid();
  if (read.protocol.version === 1) return;
  if (
    !name ||
    definition?.formatVersion !== 2 ||
    definition.schemaKind !== "typed" ||
    !definition.publicationSignature ||
    !definition.indexBindings
  )
    throw invalid();
  const checked = compileSubgraphClass(cls as typeof Subgraph);
  if (
    checked.kind !== "compiled" ||
    checked.name !== name ||
    checked.definition.publicationSignature !==
      definition.publicationSignature ||
    JSON.stringify(checked.definition) !== JSON.stringify(definition) ||
    (phase !== "registration" &&
      print((target as { typeDefs: DocumentNode }).typeDefs) !== checked.sdl)
  ) {
    throw invalid();
  }
  const bindings = new Map<string, SubgraphIndexBinding>();
  for (const [coordinate, entry] of checked.bindings) {
    if (entry.kind !== "index") continue;
    if (
      JSON.stringify(definition.indexBindings[coordinate]) !==
      JSON.stringify(entry.binding.definition)
    )
      throw invalid();
    bindings.set(coordinate, entry.binding);
  }
  if (
    !bindings.size ||
    bindings.size !== Object.keys(definition.indexBindings).length
  )
    throw invalid();
  const computed = definition.entries.flatMap((entry) =>
    entry.kind === "computed-field" && entry.access.kind === "manual"
      ? [entry.typeName + "." + entry.fieldName]
      : [],
  );
  return {
    name,
    signature: definition.publicationSignature,
    signatures: coordinateSignatures(checked.definition),
    bindings,
    computed,
  };
}

/** Only protocol-backed instances have a schema fixed before setup. */
export function hasSubgraphProtocol(instance: object): boolean {
  const cls: unknown = (Object.getPrototypeOf(instance) as object | null)
    ?.constructor;
  return readSubgraphProtocol(cls).kind === "supported";
}

export function isSubgraphBase(candidate: unknown): boolean {
  const read = readSubgraphProtocol(candidate);
  return (
    read.kind === "supported" && read.protocol.describe().name === undefined
  );
}
