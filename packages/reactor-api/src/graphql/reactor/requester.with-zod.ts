import {
  decodeIndexCatalog,
  decodeIndexExplanation,
  IndexQueryError,
} from "document-model";
import type { DocumentNode, OperationDefinitionNode } from "graphql";
import { Kind } from "graphql";
import type {
  DocumentModelResultPage,
  JobInfo,
  PhDocumentResultPage,
  Requester,
  Sdk,
} from "./gen/graphql.js";
import type { FetchLike } from "./requester.js";
import { createFetchRequester } from "./requester.js";
import {
  ActionEvaluationsDTO,
  BatchExecutionResultDTO,
  CreateDefaultsDTO,
  CreateReceiptDTO,
  WriteBarrierDTO,
  DocumentChangeEventDTO,
  DocumentModelResultPageDTO,
  DocumentRelationshipResultPageDTO,
  DocumentWithChildrenAndOperationsDTO,
  DocumentWithChildrenDTO,
  DriveNodeDTO,
  DriveNodeListDTO,
  DriveNodePageDTO,
  ConsistencyTokenFieldsDTO,
  IndexPageDTO,
  IndexUpdateDTO,
  JobChangeEventDTO,
  JobInfoFieldsDTO,
  MoveRelationshipResultDTO,
  OperationResultPageDTO,
  PHDocumentDTO,
  PHDocumentResultPageDTO,
  UndoRedoTargetsDTO,
} from "./validation.js";

type OperationName = keyof Sdk;
type OperationHandler = (
  data: Record<string, unknown>,
  variables?: unknown,
) => void;

// This type enforces that ALL operations from Sdk must have a handler
// TypeScript will error if any operation is missing
type OperationValidators = { [K in OperationName]: OperationHandler };

// Validation handlers for each operation
// TypeScript will error if any operation from Sdk is missing
const operationValidators: OperationValidators = {
  GetDocument: (data) => {
    if (data.document) {
      DocumentWithChildrenDTO.parse(data.document);
    }
  },
  GetDocumentWithOperations: (data) => {
    if (data.document) {
      DocumentWithChildrenAndOperationsDTO.parse(data.document);
    }
  },
  GetDocumentModels: (data) => {
    if (data.documentModels) {
      DocumentModelResultPageDTO.parse(
        data.documentModels as DocumentModelResultPage,
      );
    }
  },
  GetDocumentOutgoingRelationships: (data) => {
    if (data.documentOutgoingRelationships) {
      PHDocumentResultPageDTO.parse(
        data.documentOutgoingRelationships as PhDocumentResultPage,
      );
    }
  },
  GetDocumentIncomingRelationships: (data) => {
    if (data.documentIncomingRelationships) {
      PHDocumentResultPageDTO.parse(
        data.documentIncomingRelationships as PhDocumentResultPage,
      );
    }
  },
  GetDocumentOutgoingRelationshipEdges: (data) => {
    if (data.documentOutgoingRelationshipEdges) {
      DocumentRelationshipResultPageDTO.parse(
        data.documentOutgoingRelationshipEdges,
      );
    }
  },
  GetDocumentIncomingRelationshipEdges: (data) => {
    if (data.documentIncomingRelationshipEdges) {
      DocumentRelationshipResultPageDTO.parse(
        data.documentIncomingRelationshipEdges,
      );
    }
  },
  FindDocuments: (data) => {
    if (data.findDocuments) {
      PHDocumentResultPageDTO.parse(data.findDocuments as PhDocumentResultPage);
    }
  },
  GetDocumentOperations: (data) => {
    if (data.documentOperations) {
      OperationResultPageDTO.parse(data.documentOperations);
    }
  },
  GetJobStatus: (data) => {
    if (data.jobStatus) {
      JobInfoFieldsDTO.parse(data.jobStatus as JobInfo);
    }
  },
  GetConsistencyTokenFields: (data) => {
    ConsistencyTokenFieldsDTO.parse(data.__type);
    ConsistencyTokenFieldsDTO.parse(data.mutations);
  },
  GetJobStatusWithBarrier: (data) => operationValidators.GetJobStatus(data),
  InspectIndexes: (data) => {
    data.inspectIndexes = decodeIndexCatalog(data.inspectIndexes);
  },
  ExplainIndex: (data, variables) => {
    const probe =
      typeof variables === "object" &&
      variables !== null &&
      "probe" in variables &&
      variables.probe !== undefined;
    data.explainIndex = decodeIndexExplanation(data.explainIndex, probe);
  },
  QueryIndex: (data) => {
    if (!IndexPageDTO.safeParse(data.queryIndex).success)
      throw new IndexQueryError("INDEX_UNAVAILABLE");
  },
  SubscribeIndex: (data) => {
    if (!IndexUpdateDTO.safeParse(data.subscribeIndex).success)
      throw new IndexQueryError("INDEX_UNAVAILABLE");
  },
  GetDocumentServed: () => {
    // Returns a boolean
  },
  GetCreateDefaults: (data) => {
    if (data.createDefaults) {
      CreateDefaultsDTO.parse(data.createDefaults);
    }
  },
  GetCreateProtocolVersions: (data) => {
    if (data.createDefaults) {
      CreateDefaultsDTO.pick({ protocolVersions: true }).parse(
        data.createDefaults,
      );
    }
  },
  GetUndoRedoTargets: (data) => {
    if (data.undoRedoTargets) {
      UndoRedoTargetsDTO.parse(data.undoRedoTargets);
    }
  },
  GetDriveNodes: (data) => {
    if (data.driveNodes) {
      DriveNodePageDTO.parse(data.driveNodes);
    }
  },
  GetDriveNode: (data) => {
    if (data.driveNode) {
      DriveNodeDTO.parse(data.driveNode);
    }
  },
  GetDriveDescendants: (data) => {
    if (data.driveDescendants) {
      DriveNodeListDTO.parse(data.driveDescendants);
    }
  },
  EvaluateActions: (data) => {
    if (data.evaluateActions) {
      ActionEvaluationsDTO.parse(data.evaluateActions);
    }
  },
  // Mutations
  CreateDocumentWithBarrier: (data) => {
    if (!CreateReceiptDTO.safeParse(data.createDocumentWithBarrier).success)
      throw new IndexQueryError("INDEX_UNAVAILABLE", true);
  },
  DeleteDocumentWithBarrier: (data) => {
    if (!WriteBarrierDTO.safeParse(data.deleteDocumentWithBarrier).success)
      throw new IndexQueryError("INDEX_UNAVAILABLE", true);
  },
  CombineIndexBarriers: (data) => {
    const result = WriteBarrierDTO.safeParse(data.combineIndexBarriers);
    if (!result.success || !result.data.indexBarrier)
      throw new IndexQueryError("INDEX_UNAVAILABLE", true);
  },
  CreateDocument: (data) => {
    if (data.createDocument) {
      PHDocumentDTO.parse(data.createDocument);
    }
  },
  CreateEmptyDocument: (data) => {
    if (data.createEmptyDocument) {
      PHDocumentDTO.parse(data.createEmptyDocument);
    }
  },
  MutateDocument: (data) => {
    if (data.mutateDocument) {
      PHDocumentDTO.parse(data.mutateDocument);
    }
  },
  ExecuteBatch: (data) => {
    if (data.executeBatch) {
      BatchExecutionResultDTO.parse(data.executeBatch);
    }
  },
  ExecuteBatchWithBarrier: (data) => operationValidators.ExecuteBatch(data),
  MutateDocumentAsync: (data) =>
    JobInfoFieldsDTO.parse(data.mutateDocumentAsync),
  MutateDocumentAsyncWithBarrier: (data) =>
    operationValidators.MutateDocumentAsync(data),
  RenameDocument: (data) => {
    if (data.renameDocument) {
      PHDocumentDTO.parse(data.renameDocument);
    }
  },
  SetPreferredEditor: (data) => {
    if (data.setPreferredEditor) {
      PHDocumentDTO.parse(data.setPreferredEditor);
    }
  },
  AddRelationship: (data) => {
    if (data.addRelationship) {
      PHDocumentDTO.parse(data.addRelationship);
    }
  },
  UpdateRelationship: (data) => {
    if (data.updateRelationship) {
      PHDocumentDTO.parse(data.updateRelationship);
    }
  },
  RemoveRelationship: (data) => {
    if (data.removeRelationship) {
      PHDocumentDTO.parse(data.removeRelationship);
    }
  },
  MoveRelationship: (data) => {
    if (data.moveRelationship) {
      MoveRelationshipResultDTO.parse(data.moveRelationship);
    }
  },
  DeleteDocument: (data) => {
    if (data.deleteDocument !== undefined) {
      // Returns a boolean
    }
  },
  DeleteDocumentSigned: (data) => {
    if (data.deleteDocument !== undefined) {
      // Returns a boolean
    }
  },
  DeleteDocuments: (data) => {
    if (data.deleteDocuments !== undefined) {
      // Returns a boolean
    }
  },
  // Subscriptions
  DocumentChanges: (data) => {
    if (data.documentChanges) {
      DocumentChangeEventDTO.parse(data.documentChanges);
    }
  },
  JobChanges: (data) => {
    if (data.jobChanges) {
      JobChangeEventDTO.parse(data.jobChanges);
    }
  },
  // Sync operations (used inline by reactor/gql-req-channel.ts, not through this SDK)
  PollSyncEnvelopes: () => {},
  TouchChannel: () => {},
  PushSyncEnvelopes: () => {},
};

export function createValidatingRequester(
  url: string,
  fetchImpl: FetchLike,
  headers?: Record<string, string>,
): Requester<Pick<RequestInit, "signal">> {
  const base = createFetchRequester(url, fetchImpl, headers);
  return async <R, V>(
    document: DocumentNode,
    variables?: V,
    options?: RequestInit,
  ): Promise<R> => {
    const data = (await base(document, variables, options)) as R;

    // Extract operation name from the document
    const operationDef = document.definitions.find(
      (d): d is OperationDefinitionNode =>
        d.kind === Kind.OPERATION_DEFINITION && !!d.name,
    );
    const operationName = operationDef?.name?.value;

    // Validate based on operation name
    if (data && operationName && operationName in operationValidators) {
      const validator = operationValidators[operationName as OperationName];
      validator(data as Record<string, unknown>, variables);
    }

    return data;
  };
}
