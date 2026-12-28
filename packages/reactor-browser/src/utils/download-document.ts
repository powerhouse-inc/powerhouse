import type { PHDocument } from "@powerhousedao/shared/document-model";
import normalizeException from "normalize-exception";
import { exportFile } from "../actions/document.js";

function defaultHandleError(error: Error) {
  console.error(`Failed to export document: ${error.message}`);
}

export function downloadDocument(
  document: PHDocument | undefined,
  handleError = defaultHandleError,
) {
  if (!document) return;
  exportFile(document).catch((error) => handleError(normalizeException(error)));
}
