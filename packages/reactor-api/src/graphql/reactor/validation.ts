import { z } from "zod";

// Scalar DTOs
export const JSONObjectDTO = z.unknown();
export const DateTimeDTO = z.union([z.string(), z.date()]);

export const DocumentModelStateDTO = z
  .object({
    id: z.string(),
    name: z.string(),
    namespace: z.string().nullable().optional(),
    version: z.string().nullable().optional(),
    specification: JSONObjectDTO.nullable().optional(),
  })
  .strip();

export const DocumentModelResultPageDTO = z
  .object({
    items: z.array(DocumentModelStateDTO),
    hasNextPage: z.boolean(),
    hasPreviousPage: z.boolean(),
    cursor: z.string().nullable().optional(),
  })
  .strip();

export const RevisionEntryDTO = z
  .object({
    scope: z.string(),
    revision: z.number().int(),
  })
  .strip();

export const PHDocumentDTO = z
  .object({
    id: z.string(),
    slug: z.string().nullable().optional(),
    name: z.string(),
    documentType: z.string(),
    state: JSONObjectDTO,
    revisionsList: z.array(RevisionEntryDTO),
    createdAtUtcIso: DateTimeDTO,
    lastModifiedAtUtcIso: DateTimeDTO,
  })
  .strip();

export const PHDocumentResultPageDTO = z
  .object({
    items: z.array(PHDocumentDTO),
    hasNextPage: z.boolean(),
    hasPreviousPage: z.boolean(),
    cursor: z.string().nullable().optional(),
  })
  .strip();

export const DocumentRelationshipDTO = z
  .object({
    sourceId: z.string(),
    targetId: z.string(),
    relationshipType: z.string(),
    metadata: JSONObjectDTO.nullable().optional(),
    createdAt: DateTimeDTO,
    updatedAt: DateTimeDTO,
  })
  .strip();

export const DocumentRelationshipResultPageDTO = z
  .object({
    items: z.array(DocumentRelationshipDTO),
    hasNextPage: z.boolean(),
    hasPreviousPage: z.boolean(),
    cursor: z.string().nullable().optional(),
  })
  .strip();

export const DocumentWithChildrenDTO = z
  .object({
    document: PHDocumentDTO,
    childIds: z.array(z.string()),
  })
  .strip();

export const MoveRelationshipResultDTO = z
  .object({
    source: PHDocumentDTO,
    target: PHDocumentDTO,
  })
  .strip();

export const WriteBarrierDTO = z.object({
  indexBarrier: z.string().min(1).nullable(),
});
export const CreateReceiptDTO = WriteBarrierDTO.extend({
  document: PHDocumentDTO,
});

export const ConsistencyTokenDTO = z
  .object({
    version: z.number().int(),
    indexBarrier: z.string().min(1).nullish(),
    createdAtUtcIso: z.string(),
    coordinates: z.array(
      z
        .object({
          documentId: z.string(),
          scope: z.string(),
          branch: z.string(),
          operationIndex: z.number().int(),
        })
        .strip(),
    ),
  })
  .strip();

export const IndexPageDTO = z.object({
  results: z.array(z.record(z.string(), z.unknown())),
  coverage: z.enum(["eventual", "complete"]),
  partial: z.boolean(),
  nextCursor: z.string().min(1).nullable(),
  ranking: z.record(z.string(), z.unknown()).nullish(),
});

export const IndexUpdateDTO = z.discriminatedUnion("invalidated", [
  z.object({ invalidated: z.literal(false), page: IndexPageDTO }),
  z.object({ invalidated: z.literal(true), page: z.null() }),
]);

export const ConsistencyTokenFieldsDTO = z
  .object({
    fields: z.array(z.object({ name: z.string().min(1) })).nullable(),
  })
  .nullable();

export const JobInfoDTO = z
  .object({
    id: z.string(),
    status: z.string(),
    result: JSONObjectDTO.nullable().optional(),
    error: z.string().nullable().optional(),
    createdAt: DateTimeDTO,
    completedAt: DateTimeDTO.nullable().optional(),
  })
  .strip();

export const JobInfoFieldsDTO = JobInfoDTO.extend({
  documentId: z.string(),
  errorName: z.string().nullable().optional(),
  consistencyToken: ConsistencyTokenDTO,
  meta: z
    .object({ batchId: z.string(), batchJobIds: z.array(z.string()) })
    .strip(),
}).strip();

export const BatchExecutionResultDTO = z
  .object({
    jobs: z.array(z.object({ key: z.string(), job: JobInfoFieldsDTO }).strip()),
  })
  .strip();

// Operation DTOs for GetDocumentOperations
export const ActionSignerUserDTO = z
  .object({
    address: z.string(),
    networkId: z.string(),
    chainId: z.number().int(),
  })
  .strip();

export const ActionSignerAppDTO = z
  .object({
    name: z.string(),
    key: z.string(),
  })
  .strip();

export const ActionSignerDTO = z
  .object({
    signatures: z.array(z.string()),
    user: ActionSignerUserDTO.nullable().optional(),
    app: ActionSignerAppDTO.nullable().optional(),
  })
  .strip();

export const ActionContextDTO = z
  .object({
    signer: ActionSignerDTO.nullable().optional(),
  })
  .strip();

export const OperationActionDTO = z
  .object({
    id: z.string(),
    type: z.string(),
    timestampUtcMs: z.string(),
    input: z.unknown(),
    scope: z.string(),
    context: ActionContextDTO.nullable().optional(),
  })
  .strip();

export const OperationDTO = z
  .object({
    index: z.number().int(),
    timestampUtcMs: z.string(),
    hash: z.string(),
    skip: z.number().int(),
    error: z.string().nullable().optional(),
    id: z.string().nullable().optional(),
    action: OperationActionDTO,
  })
  .strip();

export const OperationResultPageDTO = z
  .object({
    items: z.array(OperationDTO),
    hasNextPage: z.boolean(),
    hasPreviousPage: z.boolean(),
    cursor: z.string().nullable().optional(),
  })
  .strip();

export const DocumentWithChildrenAndOperationsDTO = z
  .object({
    document: PHDocumentDTO.extend({
      operations: OperationResultPageDTO.optional(),
    }),
    childIds: z.array(z.string()),
  })
  .strip();

export const DocumentChangeContextDTO = z
  .object({
    parentId: z.string().nullable().optional(),
    childId: z.string().nullable().optional(),
  })
  .strip();

export const DocumentChangeEventDTO = z
  .object({
    type: z.string(),
    documents: z.array(PHDocumentDTO),
    context: DocumentChangeContextDTO.nullable().optional(),
  })
  .strip();

export const CreateDefaultsDTO = z
  .object({
    signaturePolicy: z.string(),
    protocolVersions: JSONObjectDTO,
  })
  .strip();

export const UndoRedoTargetsDTO = z
  .object({
    undoTarget: z.string().nullable().optional(),
    redoTarget: z.string().nullable().optional(),
  })
  .strip();

export const DriveNodeDTO = z
  .object({
    id: z.string(),
    driveId: z.string(),
    name: z.string(),
    parentFolder: z.string().nullable().optional(),
    documentType: z.string().optional(),
  })
  .strip();

export const DriveNodeListDTO = z.array(DriveNodeDTO);

export const DriveNodePageDTO = z
  .object({
    results: z.array(DriveNodeDTO),
    nextCursor: z.string().nullable().optional(),
    hasMore: z.boolean(),
  })
  .strip();

export const ActionEvaluationDTO = z
  .object({
    decision: z.enum(["ALLOW", "DENY"]),
    reason: z.string().nullable().optional(),
  })
  .strip();

export const ActionEvaluationsDTO = z
  .object({
    evaluations: z.array(ActionEvaluationDTO),
    allAllowed: z.boolean(),
    anyAllowed: z.boolean(),
    allDenied: z.boolean(),
    anyDenied: z.boolean(),
  })
  .strip();

export const JobChangeEventDTO = z
  .object({
    jobId: z.string(),
    status: z.string(),
    result: JSONObjectDTO.nullable().optional(),
    error: z.string().nullable().optional(),
  })
  .strip();
