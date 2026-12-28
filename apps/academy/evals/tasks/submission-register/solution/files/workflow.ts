import { Workflow } from "@powerhousedao/workflow/document-models/workflow";

export type RegisterSetup = {
  registerId: string;
  reactorConnectionId: string;
  pieceVersion: string;
};

export function registerActions({
  registerId,
  reactorConnectionId,
  pieceVersion,
}: RegisterSetup) {
  const actions = Workflow.actions;
  const reactor = {
    pieceName: "@powerhousedao/piece-reactor",
    pieceVersion,
    reactorConnectionId,
  };
  return [
    actions.setWorkflowName({ name: "Register proposal submission" }),
    actions.setTrigger({
      id: "submission",
      ...reactor,
      triggerName: "document-event",
      config: { documentType: "grants/proposal", actionType: "SUBMIT" },
    }),
    actions.addStep({
      id: "register",
      key: "register",
      name: "Record submission",
      ...reactor,
      actionName: "document-dispatch",
      config: {
        documentId: registerId,
        actions: [
          {
            type: "APPEND_ENTRY",
            input: {
              proposalId: "{{trigger.payload.documentId}}",
              number: "{{trigger.payload.action.input.number}}",
              submittedAt: "{{trigger.payload.operation.timestampUtcMs}}",
            },
          },
        ],
      },
      propertySettings: [{ prop: "actions", mode: "EXPRESSION" }],
    }),
    actions.addEdge({
      id: "record",
      from: "submission",
      to: "register",
      port: "next",
    }),
    actions.publishWorkflow({ publishedAt: new Date().toISOString() }),
    actions.setWorkflowStatus({ status: "ENABLED" }),
  ];
}
