/**
 * The Connection document hooks the editors use. The node build replaces
 * this file with a stub, since a host renders no editor.
 */
import type { DocumentDispatch } from "@powerhousedao/reactor-browser";
import {
  useDocumentById,
  useSelectedDocument,
} from "@powerhousedao/reactor-browser";
import type { ActionOf, DocumentOf } from "document-model";
import { Connection } from "../index.js";

type ConnectionDocument = DocumentOf<typeof Connection>;
type ConnectionAction = ActionOf<typeof Connection>;

// An assertion narrows only through an explicitly typed name.
const assertIsConnectionDocument: (
  document: unknown,
) => asserts document is ConnectionDocument =
  Connection.utils.assertIsDocumentOfType;

/** A connection by its id; undefined while it loads or when the id names another type. */
export function useConnectionDocumentById(
  documentId: string | null | undefined,
):
  | [ConnectionDocument, DocumentDispatch<ConnectionAction>]
  | [undefined, undefined] {
  const [document, dispatch] = useDocumentById(documentId);
  if (!Connection.utils.isDocumentOfType(document)) {
    return [undefined, undefined];
  }
  return [document, dispatch];
}

/** The selected document, which must be a connection. */
export function useSelectedConnectionDocument(): [
  ConnectionDocument,
  DocumentDispatch<ConnectionAction>,
] {
  const [document, dispatch] = useSelectedDocument();
  assertIsConnectionDocument(document);
  return [document, dispatch];
}
