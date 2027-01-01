import {
  canonicalIndexJson,
  sealIndexPlan,
  sealIndexSelectorProgram,
  type ModelIndexSelector,
} from "@powerhousedao/shared/definition";
import { SelectorWorkerUnavailable, type SelectorPool } from "./pool.js";

export async function verifySelectorHost(
  pool: SelectorPool,
  signal?: AbortSignal,
): Promise<boolean> {
  const program = sealIndexSelectorProgram({
    id: ["powerhouse/selector-probe", 1, "byNames", "select"],
    revision: 1,
    toolchain: "conformance-v1",
    body: [
      "call",
      "Object.keys",
      [["get", ["slot", 0], ["literal", "record"]]],
    ],
  });
  const [documentType, version, name] = program.id;
  const selector: ModelIndexSelector = {
    id: program.id,
    revision: 1,
    runtime: 1,
    decoder: 1,
    programDigest: program.programDigest,
    inputs: { record: ["state", "global"] },
    signature: { bindings: [], types: {} },
  };
  const handle = sealIndexPlan({
    formatVersion: 1,
    name,
    documentType,
    version,
    source: "model",
    kind: "ordered",
    mode: "set",
    key: [
      {
        type: "String",
        codec: "text-v1",
        nullable: false,
        direction: "asc",
        nulls: "skip",
      },
    ],
    scope: "global",
    include: {},
    selector,
    dependencies: [
      { alias: "doc", documentType, version, paths: [["state", "global"]] },
    ],
  });
  try {
    const names = ["2", "10", "title", "\uE000", "\u{10000}"];
    for (const order of [names, [...names].reverse()]) {
      const record = Object.fromEntries(order.map((name) => [name, null]));
      const encoded = JSON.stringify({ record });
      const value = await pool.run(
        { handle, selector, program, encoded, limits: {} },
        signal,
        2_000,
      );
      if (canonicalIndexJson(value) !== canonicalIndexJson(names)) return false;
    }
    return true;
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof SelectorWorkerUnavailable) throw error;
    return false;
  }
}
