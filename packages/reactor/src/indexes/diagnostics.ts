import { indexFailureProbe, type IndexProbeTarget } from "./probe.js";
import { IndexReadSuperseded } from "./cuts.js";
import { checkRelease, visibleInputs } from "./execution.js";
import type { IndexProviderHost } from "./providers/host.js";
import { defaultIndexLimits, indexReadSignature } from "document-model";
import type { IndexVisibility } from "./access.js";
import type { InstalledIndex } from "./catalog.js";
import type {
  IndexCapabilities,
  IndexCatalogEntry,
  IndexExplanation,
} from "./types.js";

function capabilities(
  { handle, embeddings, limits = defaultIndexLimits }: InstalledIndex,
  isolatedSelectors: boolean,
): IndexCapabilities {
  const complete = Boolean(
    handle.requiresComplete ||
    handle.requiresStrict ||
    handle.mode === "group" ||
    handle.kind !== "ordered",
  );
  return {
    defaults: {
      consistency: complete ? "complete" : "eventual",
      failOnProjectionError: complete,
      branch: "main",
      limit: limits.defaultPageSize,
    },
    modes: {
      consistency: complete ? ["complete"] : ["eventual", "complete"],
      snapshot: limits.snapshotLifetimeMs > 0,
      subscribe: true,
      kinds: [handle.kind],
      ...(embeddings && {
        textEmbeddings: [...embeddings.keys()].sort((a, b) => a - b),
      }),
      isolatedSelectors,
    },
    limits,
  };
}

export async function catalogEntry(
  plan: InstalledIndex,
  isolatedSelectors: boolean,
  providers?: IndexProviderHost,
): Promise<IndexCatalogEntry> {
  const disclosures = (await providers?.disclosures(plan)) ?? [];
  return {
    id: [...plan.id],
    signature: indexReadSignature(plan.handle),
    externalProcessing: disclosures.map((d) => d.name),
    ...(disclosures.length && { disclosures }),
    ...capabilities(plan, isolatedSelectors),
  };
}

async function probeFailure(
  visibility: IndexVisibility,
  probe: IndexProbeTarget,
) {
  const { context, plan } = visibility;
  const { generation } = await context.store.serving(plan, visibility.signal);
  const evidence = await visibleInputs(visibility, generation, {
    required: new Set(),
    probe,
  }).catch((error: unknown) => {
    if (error instanceof IndexReadSuperseded) return;
    throw error;
  });
  if (!evidence || !(await checkRelease(visibility, evidence))) return;
  return indexFailureProbe(evidence.inputs[0]?.failure);
}

export async function explain(
  visibility: IndexVisibility,
  probe?: IndexProbeTarget,
  pinned = false,
): Promise<IndexExplanation | undefined> {
  // A retained snapshot is strict. A later failure belongs to a different cut.
  const failure =
    probe && (pinned ? null : await probeFailure(visibility, probe));
  if (probe && failure === undefined) return;
  const { handle } = visibility.plan;
  const steps =
    handle.source === "model"
      ? ["seek visible entries", "verify source access", "page in key order"]
      : [
          "verify source access",
          "evaluate on visible contributions",
          handle.kind === "ordered" ? "page in key order" : "rank visible rows",
        ];
  const result: IndexExplanation = {
    kind: "powerhouse.index-explanation",
    formatVersion: 1,
    binding: "matched",
    order: handle.key,
    steps,
    ...capabilities(
      visibility.plan,
      visibility.context.store.selectors.available,
    ),
    ...(failure !== undefined && { failure }),
  };
  return result;
}
