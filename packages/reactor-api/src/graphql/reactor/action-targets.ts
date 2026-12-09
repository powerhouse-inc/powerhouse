import {
  DOCUMENT_SCOPE_ACTION_TYPES,
  targetDocumentId,
} from "@powerhousedao/shared/document-model";
import { GraphQLError } from "graphql";

/** The input fields a document-scope action names documents by. */
const DOCUMENT_ID_FIELDS = ["documentId", "sourceId", "targetId"] as const;

/**
 * The document an action writes, routed as the reactor routes it: a
 * document-scope action writes the document its input names
 * (`targetDocumentId`), every other action the job's document, whatever its
 * input carries.
 *
 * A document-scope action whose ids are present but not non-empty strings is
 * refused. The reactor tests them for truthiness only and stores the raw
 * value, so a number would slip past every check made on strings and still
 * name a document.
 */
export function writtenDocumentId(
  type: string,
  input: unknown,
  jobDocument: string,
): string {
  if (!DOCUMENT_SCOPE_ACTION_TYPES.has(type)) return jobDocument;
  const fields = (input ?? {}) as Record<string, unknown>;
  for (const field of DOCUMENT_ID_FIELDS) {
    const value = fields[field];
    if (
      value !== undefined &&
      (typeof value !== "string" || value.length === 0)
    ) {
      throw new GraphQLError(
        `${type} input ${field} must be a non-empty string`,
      );
    }
  }
  return targetDocumentId({ type, input }, jobDocument);
}

/**
 * The edge an ADD_RELATIONSHIP creates, for the check on its target; undefined
 * for any other action, or one with no target the reactor would accept. Read
 * after {@link writtenDocumentId}, which refuses a target id that is not a
 * string.
 */
export function newEdge(
  type: string,
  input: unknown,
): { targetId: string; relationshipType: unknown } | undefined {
  if (type !== "ADD_RELATIONSHIP") return undefined;
  const fields = (input ?? {}) as {
    targetId?: unknown;
    relationshipType?: unknown;
  };
  if (typeof fields.targetId !== "string" || !fields.targetId) {
    return undefined;
  }
  return {
    targetId: fields.targetId,
    relationshipType: fields.relationshipType,
  };
}
