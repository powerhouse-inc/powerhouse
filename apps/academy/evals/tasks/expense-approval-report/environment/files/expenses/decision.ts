import type { ActionOf } from "document-model";
import type { Workflow } from "@powerhousedao/workflow/document-models/workflow";

export function decisionActions(
  pieceVersion: string,
  reactorConnectionId: string,
): ActionOf<typeof Workflow>[] {
  return [];
}
