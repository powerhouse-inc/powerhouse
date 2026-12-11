/**
 * WARNING: DO NOT EDIT
 * This file is auto-generated and updated by codegen
 */
import {
  BaseDocumentHeaderSchema,
  BaseDocumentStateSchema,
  normalizeDocumentModelVersion,
} from "document-model";
import { z } from "zod";
import { VetraPackagePHStateSchema as VetraPackagePHStateSchemaV1 } from "../../v1/gen/document-schema.js";
import { vetraPackageDocumentType } from "./document-type.js";
import { VetraPackageStateSchema } from "./schema/zod.js";
import type { VetraPackageDocument, VetraPackagePHState } from "./types.js";

/** Schema for validating the header object of a VetraPackage document */
export const VetraPackageDocumentHeaderSchema = BaseDocumentHeaderSchema.extend(
  {
    documentType: z.literal(vetraPackageDocumentType),
  },
);

/** Schema for validating the state object of a VetraPackage document */
export const VetraPackagePHStateSchema = BaseDocumentStateSchema.extend({
  global: VetraPackageStateSchema(),
});

export const VetraPackageDocumentSchema = z.object({
  header: VetraPackageDocumentHeaderSchema,
  state: VetraPackagePHStateSchema,
  initialState: VetraPackagePHStateSchema,
});

const VetraPackagePHStateSchemasByVersion: Record<number, z.ZodType> = {
  1: VetraPackagePHStateSchemaV1,
  2: VetraPackagePHStateSchema,
};

const VetraPackageDocumentSchemasByVersion: Record<number, z.ZodType> = {
  1: z.object({
    header: VetraPackageDocumentHeaderSchema,
    state: VetraPackagePHStateSchemaV1,
    initialState: VetraPackagePHStateSchemaV1,
  }),
  2: VetraPackageDocumentSchema,
};

/** The document model version stamped in a state's document scope. States stamped with 0 or nothing predate versioning and are treated as version 1. */
function stampedDocumentModelVersion(state: unknown): number {
  if (typeof state !== "object" || state === null) return 1;
  const documentScope = (state as { document?: unknown }).document;
  if (typeof documentScope !== "object" || documentScope === null) return 1;
  const version = (documentScope as { version?: unknown }).version;
  return normalizeDocumentModelVersion(
    typeof version === "number" ? version : undefined,
  );
}

function resolveVetraPackagePHStateSchema(state: unknown): z.ZodType {
  const schema =
    VetraPackagePHStateSchemasByVersion[stampedDocumentModelVersion(state)];
  return schema ?? VetraPackagePHStateSchema;
}

function resolveVetraPackageDocumentSchema(document: unknown): z.ZodType {
  const state =
    typeof document === "object" && document !== null
      ? (document as { state?: unknown }).state
      : undefined;
  const schema =
    VetraPackageDocumentSchemasByVersion[stampedDocumentModelVersion(state)];
  return schema ?? VetraPackageDocumentSchema;
}

/** Simple helper function to check if a state object is a VetraPackage document state object. Validates against the schema of the version the state is stamped with. */
export function isVetraPackageState(
  state: unknown,
): state is VetraPackagePHState {
  return resolveVetraPackagePHStateSchema(state).safeParse(state).success;
}

/** Simple helper function to assert that a document state object is a VetraPackage document state object. Validates against the schema of the version the state is stamped with. */
export function assertIsVetraPackageState(
  state: unknown,
): asserts state is VetraPackagePHState {
  resolveVetraPackagePHStateSchema(state).parse(state);
}

/** Simple helper function to check if a document is a VetraPackage document. Validates against the schema of the version the document is stamped with, so documents on older versions remain valid until they are upgraded. */
export function isVetraPackageDocument(
  document: unknown,
): document is VetraPackageDocument {
  return resolveVetraPackageDocumentSchema(document).safeParse(document)
    .success;
}

/** Simple helper function to assert that a document is a VetraPackage document. Validates against the schema of the version the document is stamped with, so documents on older versions remain valid until they are upgraded. */
export function assertIsVetraPackageDocument(
  document: unknown,
): asserts document is VetraPackageDocument {
  resolveVetraPackageDocumentSchema(document).parse(document);
}
