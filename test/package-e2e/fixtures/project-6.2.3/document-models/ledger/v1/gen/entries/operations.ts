/**
 * WARNING: DO NOT EDIT
 * This file is auto-generated and updated by codegen
 */
import { type SignalDispatch } from "document-model";
import type { LedgerGlobalState } from "../types.js";
import type { AddEntryAction, RemoveEntryAction } from "./actions.js";

export interface LedgerEntriesOperations {
  addEntryOperation: (
    state: LedgerGlobalState,
    action: AddEntryAction,
    dispatch?: SignalDispatch,
  ) => void;
  removeEntryOperation: (
    state: LedgerGlobalState,
    action: RemoveEntryAction,
    dispatch?: SignalDispatch,
  ) => void;
}
