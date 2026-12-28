import { z } from "zod";
import { DocumentModelGlobalStateSchema } from "./schemas.js";
import type { DocumentModelPHState } from "./types.js";

export const BaseDocumentHeaderSchema = z.object({
  id: z.string(),
  name: z.string(),
  createdAtUtcIso: z.string(),
  lastModifiedAtUtcIso: z.string(),
  documentType: z.string(),
});

export const BaseDocumentStateSchema = z.object({
  global: z.unknown(),
});

export const DocumentModelPHStateSchema = BaseDocumentStateSchema.extend({
  global: DocumentModelGlobalStateSchema(),
});

export function isDocumentModelState(
  state: unknown,
): state is DocumentModelPHState {
  return DocumentModelPHStateSchema.safeParse(state).success;
}

export function assertIsDocumentModelState(
  state: unknown,
): asserts state is DocumentModelPHState {
  DocumentModelPHStateSchema.parse(state);
}
