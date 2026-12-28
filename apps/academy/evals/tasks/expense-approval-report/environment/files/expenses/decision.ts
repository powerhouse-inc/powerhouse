import type { ActionOf } from "document-model";
import type { Workflow } from "@powerhousedao/workflow/document-models/workflow";

export function decisionActions(
  _pieceVersion: string,
  _reactorConnectionId: string,
): ActionOf<typeof Workflow>[] {
  return [];
}
