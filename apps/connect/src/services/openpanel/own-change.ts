import type { OperationWithContext } from "@powerhousedao/shared/document-model";

function timeOf(timestampUtcMs: string): number {
  const ms = Number(timestampUtcMs);
  return Number.isNaN(ms) ? Date.parse(timestampUtcMs) : ms;
}

/**
 * Whether a change was made in this browser since `sessionStartMs`.
 *
 * `startFrom: "current"` is not enough: a drive opened for the first time, or
 * added again, delivers its whole history after the processor registered, and
 * so do changes other people make. Each browser signs with a key of its own; an
 * unsigned change is only known by its time.
 */
export function createOwnChangeFilter(
  sessionStartMs: number,
  ownDid: () => string | undefined,
): (op: OperationWithContext) => boolean {
  return ({ operation }) => {
    if (!(timeOf(operation.timestampUtcMs) >= sessionStartMs)) return false;
    const key = operation.action.context?.signer?.app?.key;
    return !key || key === ownDid();
  };
}
