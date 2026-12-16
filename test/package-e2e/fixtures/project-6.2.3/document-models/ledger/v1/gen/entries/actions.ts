/**
 * WARNING: DO NOT EDIT
 * This file is auto-generated and updated by codegen
 */
import type { Action } from "document-model";
import type { AddEntryInput, RemoveEntryInput } from "../types.js";

export type AddEntryAction = Action & {
  type: "ADD_ENTRY";
  input: AddEntryInput;
};
export type RemoveEntryAction = Action & {
  type: "REMOVE_ENTRY";
  input: RemoveEntryInput;
};

export type LedgerEntriesAction = AddEntryAction | RemoveEntryAction;
