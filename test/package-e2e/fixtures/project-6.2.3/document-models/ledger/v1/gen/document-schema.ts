/**
 * WARNING: DO NOT EDIT
 * This file is auto-generated and updated by codegen
 */
import {
  BaseDocumentHeaderSchema,
  BaseDocumentStateSchema,
} from "document-model";
import { z } from "zod";
import { ledgerDocumentType } from "./document-type.js";
import { LedgerStateSchema } from "./schema/zod.js";
import type { LedgerDocument, LedgerPHState } from "./types.js";

/** Schema for validating the header object of a Ledger document */
export const LedgerDocumentHeaderSchema = BaseDocumentHeaderSchema.extend({
  documentType: z.literal(ledgerDocumentType),
});

/** Schema for validating the state object of a Ledger document */
export const LedgerPHStateSchema = BaseDocumentStateSchema.extend({
  global: LedgerStateSchema(),
});

export const LedgerDocumentSchema = z.object({
  header: LedgerDocumentHeaderSchema,
  state: LedgerPHStateSchema,
  initialState: LedgerPHStateSchema,
});

/** Simple helper function to check if a state object is a Ledger document state object */
export function isLedgerState(state: unknown): state is LedgerPHState {
  return LedgerPHStateSchema.safeParse(state).success;
}

/** Simple helper function to assert that a document state object is a Ledger document state object */
export function assertIsLedgerState(
  state: unknown,
): asserts state is LedgerPHState {
  LedgerPHStateSchema.parse(state);
}

/** Simple helper function to check if a document is a Ledger document */
export function isLedgerDocument(
  document: unknown,
): document is LedgerDocument {
  return LedgerDocumentSchema.safeParse(document).success;
}

/** Simple helper function to assert that a document is a Ledger document */
export function assertIsLedgerDocument(
  document: unknown,
): asserts document is LedgerDocument {
  LedgerDocumentSchema.parse(document);
}
