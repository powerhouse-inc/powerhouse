import type { IndexQueryLimits } from "../query.js";
import { ModelIndexError, record } from "./error.js";

export type ModelIndexLimits = Readonly<
  Partial<
    IndexQueryLimits & Record<"items" | "rows" | "bytes" | "keyBytes", number>
  >
>;

const zeroAllowed = {
  items: false,
  rows: false,
  bytes: false,
  keyBytes: false,
  defaultPageSize: false,
  maxPageSize: false,
  maxTimeoutMs: false,
  maxQueryBytes: false,
  snapshotLifetimeMs: true,
  maxCursors: false,
  maxPinnedSnapshots: true,
  maxCursorBytes: false,
} satisfies Record<keyof ModelIndexLimits, boolean>;

export const indexPlanLimitKeys: readonly string[] = Object.freeze(
  Object.keys(zeroAllowed),
);

export function indexPlanLimits(
  value: unknown,
  extras: readonly string[] = [],
): Readonly<Record<string, number>> {
  const limits = record(
    value,
    ["limits"],
    [...indexPlanLimitKeys, ...extras],
    "LIMIT",
  );
  if (!Object.keys(limits).length)
    throw new ModelIndexError("LIMIT", "Declare at least one plan limit.", [
      "limits",
    ]);
  for (const [name, n] of Object.entries(limits)) {
    const minimum =
      zeroAllowed[name as keyof ModelIndexLimits] === true ? 0 : 1;
    if (typeof n !== "number" || !Number.isSafeInteger(n) || n < minimum)
      throw new ModelIndexError(
        "LIMIT",
        `Expected a safe integer at least ${minimum}.`,
        ["limits", name],
        [],
        {
          expected: `a safe integer at least ${minimum}`,
          received: typeof n === "number" ? String(n) : typeof n,
          repair: `Set ${name} to a safe integer at least ${minimum}.`,
        },
      );
  }
  return limits as Readonly<Record<string, number>>;
}

export function validateIndexLimits(
  value: unknown,
  extras?: readonly string[],
): void {
  indexPlanLimits(value, extras);
}
