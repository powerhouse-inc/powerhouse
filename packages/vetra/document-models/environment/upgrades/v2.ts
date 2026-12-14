/**
 * Version 1 to 2: an environment gains `verdicts`, empty, and `admitted`. A
 * version 1 environment is one Labs made itself and already runs, so it is
 * admitted once it is created (its name is set).
 */
import type { PHDocument, UpgradeTransition } from "document-model";

type Global = { name?: unknown } & Record<string, unknown>;
type Shaped = { global?: Global } & Record<string, unknown>;

function upgradeState(state: Shaped | undefined): Shaped | undefined {
  if (state?.global === undefined) return state;
  const created =
    typeof state.global.name === "string" && state.global.name !== "";
  return {
    ...state,
    global: { verdicts: [], admitted: created, ...state.global },
  };
}

export const upgradeEnvironmentToV2: UpgradeTransition = {
  toVersion: 2,
  description:
    "Environments gain verdicts, empty, and admitted: true for one that is created, false otherwise.",
  upgradeReducer(document: PHDocument) {
    const shaped = document as unknown as {
      state: Shaped;
      initialState: Shaped;
    };
    return {
      ...document,
      state: upgradeState(shaped.state),
      initialState: upgradeState(shaped.initialState),
    } as unknown as PHDocument;
  },
};
