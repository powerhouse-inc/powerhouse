import { Workflow } from "@powerhousedao/workflow/document-models/workflow";

export function decisionActions(
  pieceVersion: string,
  reactorConnectionId: string,
) {
  const actions = Workflow.actions;
  return [
    actions.addStep({
      id: "record",
      key: "record",
      name: "Record decision",
      pieceName: "@powerhousedao/piece-reactor",
      pieceVersion,
      actionName: "document-dispatch",
      reactorConnectionId,
      config: {
        documentId: "{{trigger.payload.body.reportId}}",
        actions: [
          {
            type: "RECORD_DECISION",
            input: { decision: "{{steps.review.output.body.decision}}" },
          },
        ],
      },
      propertySettings: [
        { prop: "documentId", mode: "EXPRESSION" },
        { prop: "actions", mode: "EXPRESSION" },
      ],
    }),
    actions.addEdge({
      id: "record-review",
      from: "review",
      to: "record",
      port: "next",
    }),
  ];
}
