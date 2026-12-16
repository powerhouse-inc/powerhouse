/**
 * WARNING: DO NOT EDIT
 * This file is auto-generated and updated by codegen
 * Factory methods for creating LedgerDocument instances
 */
import type { PHAuthState, PHBaseState, PHDocumentState } from "document-model";
import { createBaseState, defaultBaseState } from "document-model";
import type {
  LedgerDocument,
  LedgerGlobalState,
  LedgerLocalState,
  LedgerPHState,
} from "./types.js";
import { utils } from "./utils.js";

export function defaultGlobalState(): LedgerGlobalState {
  return { entries: [], balance: 0 };
}

export function defaultLocalState(): LedgerLocalState {
  return {};
}

export function defaultPHState(): LedgerPHState {
  return {
    ...defaultBaseState(),
    global: defaultGlobalState(),
    local: defaultLocalState(),
  };
}

export function createGlobalState(
  state?: Partial<LedgerGlobalState>,
): LedgerGlobalState {
  return {
    ...defaultGlobalState(),
    ...(state || {}),
  };
}

export function createLocalState(
  state?: Partial<LedgerLocalState>,
): LedgerLocalState {
  return {
    ...defaultLocalState(),
    ...(state || {}),
  } as LedgerLocalState;
}

export function createState(
  baseState?: Partial<PHBaseState>,
  globalState?: Partial<LedgerGlobalState>,
  localState?: Partial<LedgerLocalState>,
): LedgerPHState {
  return {
    ...createBaseState(baseState?.auth, baseState?.document),
    global: createGlobalState(globalState),
    local: createLocalState(localState),
  };
}

/**
 * Creates a LedgerDocument with custom global and local state
 * This properly handles the PHBaseState requirements while allowing
 * document-specific state to be set.
 */
export function createLedgerDocument(
  state?: Partial<{
    auth?: Partial<PHAuthState>;
    document?: Partial<PHDocumentState>;
    global?: Partial<LedgerGlobalState>;
    local?: Partial<LedgerLocalState>;
  }>,
): LedgerDocument {
  const document = utils.createDocument(
    createState(
      createBaseState(state?.auth, { version: 1, ...state?.document }),
      state?.global,
      state?.local,
    ),
  );

  return document;
}
