/**
 * WARNING: DO NOT EDIT
 * This file is auto-generated and updated by codegen
 */
import type { DocumentModelUtils, PHBaseState, Reducer } from "document-model";
import {
  baseCreateDocument,
  baseLoadFromInputVersioned,
  baseSaveToFileHandle,
  createBaseState,
} from "document-model";
import { ledgerUpgradeManifest } from "../../upgrades/upgrade-manifest.js";
import {
  assertIsLedgerDocument,
  assertIsLedgerState,
  isLedgerDocument,
  isLedgerState,
} from "./document-schema.js";
import { ledgerDocumentType } from "./document-type.js";
import { reducer } from "./reducer.js";
import type {
  LedgerGlobalState,
  LedgerLocalState,
  LedgerPHState,
} from "./types.js";

export const initialGlobalState: LedgerGlobalState = {
  entries: [],
  balance: 0,
};
export const initialLocalState: LedgerLocalState = {};

export const utils: DocumentModelUtils<LedgerPHState> = {
  fileExtension: "ldg",
  createState(state) {
    return {
      ...createBaseState(state?.auth, { version: 1, ...state?.document }),
      global: { ...initialGlobalState, ...state?.global },
      local: { ...initialLocalState, ...state?.local },
    };
  },
  createDocument(state) {
    return baseCreateDocument(utils.createState, state, ledgerDocumentType);
  },
  saveToFileHandle(document, input) {
    return baseSaveToFileHandle(document, input);
  },
  loadFromInput(input) {
    return baseLoadFromInputVersioned(input, {
      reducers: { 1: reducer as unknown as Reducer<PHBaseState> },
      upgradeManifest: ledgerUpgradeManifest,
    });
  },
  isStateOfType(state) {
    return isLedgerState(state);
  },
  assertIsStateOfType(state) {
    return assertIsLedgerState(state);
  },
  isDocumentOfType(document) {
    return isLedgerDocument(document);
  },
  assertIsDocumentOfType(document) {
    return assertIsLedgerDocument(document);
  },
};
