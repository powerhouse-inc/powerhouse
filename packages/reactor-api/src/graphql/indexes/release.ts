import type { IndexReleaseEvidence } from "@powerhousedao/reactor";
import { AsyncLocalStorage } from "node:async_hooks";
import { IndexQueryError } from "document-model";

type Revision = () => boolean;
export type ReleaseBatch = {
  decisions: IndexReleaseEvidence[];
  revisions: Revision[];
};

export type ReleaseCheck = (parent?: ReleaseBatch) => Promise<void>;

const collecting = new AsyncLocalStorage<{ active?: IndexReleaseEvidence[] }>();

export function observeRelease(
  confirm: IndexReleaseEvidence["confirm"],
  current?: IndexReleaseEvidence["current"],
) {
  collecting.getStore()?.active?.push({ confirm, current });
}

/**
 * Each field already verifies access before it returns. Earlier fields must
 * stay valid while the remaining ones run, including across subgraph calls.
 * Only a successful attempt contributes checks to its parent.
 */
export async function verifyRelease(
  signal: AbortSignal,
  checks: readonly ReleaseCheck[],
  revision: Revision,
  principal: () => Promise<void>,
  parent?: ReleaseBatch,
) {
  await principal();
  if (!checks.length) return true;
  const batch: ReleaseBatch = { decisions: [], revisions: [revision] };
  const { decisions, revisions } = batch;
  const collector: { active?: IndexReleaseEvidence[] } = { active: decisions };
  try {
    await collecting.run(collector, async () => {
      for (const check of checks) {
        if (signal.aborted) throw new IndexQueryError("INDEX_TIMEOUT");
        await check(batch);
      }
    });
    if (!parent) {
      for (const decision of decisions) {
        if (signal.aborted) throw new IndexQueryError("INDEX_TIMEOUT");
        if (!decision.current && (await decision.confirm(signal)) !== true)
          return false;
      }
    }
    await principal();
    if (!parent) {
      // Recheck the storage evidence after the last application callback,
      // then sample all live revisions together without yielding again.
      for (const decision of decisions) {
        if (signal.aborted) throw new IndexQueryError("INDEX_TIMEOUT");
        if ((await decision.confirm(signal)) !== true) return false;
      }
      if (signal.aborted) throw new IndexQueryError("INDEX_TIMEOUT");
      if (
        decisions.some(
          (decision) => decision.current && decision.current() !== true,
        )
      )
        return false;
    }
    if (!revisions.every((current) => current())) return false;
    if (parent) {
      parent.decisions.push(...decisions);
      parent.revisions.push(...revisions);
    }
    return true;
  } finally {
    delete collector.active;
    decisions.length = 0;
    revisions.length = 0;
  }
}
