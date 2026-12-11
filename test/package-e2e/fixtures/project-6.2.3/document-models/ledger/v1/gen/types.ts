/**
 * WARNING: DO NOT EDIT
 * This file is auto-generated and updated by codegen
 */
import type { PHBaseState, PHDocument } from "document-model";
import type { LedgerAction } from "./actions.js";
import type { LedgerState as LedgerGlobalState } from "./schema/types.js";

type LedgerLocalState = Record<PropertyKey, never>;

type LedgerPHState = PHBaseState & {
  global: LedgerGlobalState;
  local: LedgerLocalState;
};
type LedgerDocument = PHDocument<LedgerPHState>;

export * from "./schema/types.js";

export type {
  LedgerAction,
  LedgerDocument,
  LedgerGlobalState,
  LedgerLocalState,
  LedgerPHState,
};
