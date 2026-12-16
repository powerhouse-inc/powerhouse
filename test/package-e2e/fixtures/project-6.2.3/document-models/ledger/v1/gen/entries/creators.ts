/**
 * WARNING: DO NOT EDIT
 * This file is auto-generated and updated by codegen
 */
import { createAction } from "document-model";
import { AddEntryInputSchema, RemoveEntryInputSchema } from "../schema/zod.js";
import type { AddEntryInput, RemoveEntryInput } from "../types.js";
import type { AddEntryAction, RemoveEntryAction } from "./actions.js";

export const addEntry = (input: AddEntryInput) =>
  createAction<AddEntryAction>(
    "ADD_ENTRY",
    { ...input },
    undefined,
    AddEntryInputSchema,
    "global",
  );

export const removeEntry = (input: RemoveEntryInput) =>
  createAction<RemoveEntryAction>(
    "REMOVE_ENTRY",
    { ...input },
    undefined,
    RemoveEntryInputSchema,
    "global",
  );
