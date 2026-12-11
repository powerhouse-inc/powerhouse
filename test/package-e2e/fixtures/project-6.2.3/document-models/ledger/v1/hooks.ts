/**
 * WARNING: DO NOT EDIT
 * This file is auto-generated and updated by codegen
 */
import type { DocumentDispatch } from "@powerhousedao/reactor-browser";
import {
  useDocumentById,
  useDocumentsInSelectedDrive,
  useDocumentsInSelectedFolder,
  useSelectedDocument,
} from "@powerhousedao/reactor-browser";
import type { LedgerAction, LedgerDocument } from "document-models/ledger/v1";
import {
  assertIsLedgerDocument,
  isLedgerDocument,
} from "./gen/document-schema.js";

/** Hook to get a Ledger document by its id */
export function useLedgerDocumentById(
  documentId: string | null | undefined,
): [LedgerDocument, DocumentDispatch<LedgerAction>] | [undefined, undefined] {
  const [document, dispatch] = useDocumentById(documentId);
  if (!isLedgerDocument(document)) return [undefined, undefined];
  return [document, dispatch];
}

/** Hook to get the selected Ledger document */
export function useSelectedLedgerDocument(): [
  LedgerDocument,
  DocumentDispatch<LedgerAction>,
] {
  const [document, dispatch] = useSelectedDocument();

  assertIsLedgerDocument(document);
  return [document, dispatch] as const;
}

/** Hook to get all Ledger documents in the selected drive */
export function useLedgerDocumentsInSelectedDrive() {
  const documentsInSelectedDrive = useDocumentsInSelectedDrive();
  return documentsInSelectedDrive?.filter(isLedgerDocument);
}

/** Hook to get all Ledger documents in the selected folder */
export function useLedgerDocumentsInSelectedFolder() {
  const documentsInSelectedFolder = useDocumentsInSelectedFolder();
  return documentsInSelectedFolder?.filter(isLedgerDocument);
}
