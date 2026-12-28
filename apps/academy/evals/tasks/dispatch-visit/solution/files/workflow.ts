import { Workflow } from "@powerhousedao/workflow/document-models/workflow";
import type { RouteSetup } from "./booking.js";

export function routeActions({
  triggerId,
  pieceVersion,
  reactorConnectionId,
}: RouteSetup) {
  const actions = Workflow.actions;
  return [
    actions.setWorkflowName({ name: "Send to route" }),
    actions.addStep({
      id: "stop",
      key: "stop",
      name: "Append stop",
      pieceName: "@powerhousedao/piece-reactor",
      pieceVersion,
      actionName: "document-dispatch",
      reactorConnectionId,
      config: {
        documentId: "{{trigger.payload.routeId}}",
        actions: [
          {
            type: "ADD_STOP",
            input: {
              jobId: "{{trigger.payload.jobId}}",
              address: "{{trigger.payload.address}}",
              window: "{{trigger.payload.window}}",
            },
          },
        ],
      },
      propertySettings: [
        { prop: "documentId", mode: "EXPRESSION" },
        { prop: "actions", mode: "EXPRESSION" },
      ],
    }),
    actions.addEdge({
      id: "to-stop",
      from: triggerId,
      to: "stop",
      port: "next",
    }),
    actions.publishWorkflow({ publishedAt: new Date().toISOString() }),
    actions.setWorkflowStatus({ status: "ENABLED" }),
  ];
}
