/**
 * The Workflow document hooks the editors use. The node build replaces this
 * file with a stub, since a host renders no editor.
 */
import type { DocumentDispatch } from "@powerhousedao/reactor-browser";
import {
  useDocumentsInSelectedDrive,
  useSelectedDocument,
} from "@powerhousedao/reactor-browser";
import type { ActionOf, DocumentOf } from "document-model";
import { Workflow } from "../index.js";

type WorkflowDocument = DocumentOf<typeof Workflow>;
type WorkflowAction = ActionOf<typeof Workflow>;

// An assertion narrows only through an explicitly typed name.
const assertIsWorkflowDocument: (
  document: unknown,
) => asserts document is WorkflowDocument =
  Workflow.utils.assertIsDocumentOfType;

/** The selected document, which must be a workflow. */
export function useSelectedWorkflowDocument(): [
  WorkflowDocument,
  DocumentDispatch<WorkflowAction>,
] {
  const [document, dispatch] = useSelectedDocument();
  assertIsWorkflowDocument(document);
  return [document, dispatch];
}

/** The workflows in the selected drive. */
export function useWorkflowDocumentsInSelectedDrive():
  | WorkflowDocument[]
  | undefined {
  return useDocumentsInSelectedDrive()?.filter(Workflow.utils.isDocumentOfType);
}
