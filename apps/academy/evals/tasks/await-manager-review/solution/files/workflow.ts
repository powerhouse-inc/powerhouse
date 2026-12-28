import { Workflow } from "@powerhousedao/workflow/document-models/workflow";

export function reviewActions(pieceVersion: string) {
  const actions = Workflow.actions;
  const pieceName = "@powerhousedao/piece-core";
  return [
    actions.addStep({
      id: "review",
      key: "review",
      name: "Wait for manager",
      pieceName,
      pieceVersion,
      actionName: "waitForWebhook",
      config: {
        responseType: "json",
        status: 200,
        body: {},
        includeResumeUrl: true,
      },
    }),
    actions.addStep({
      id: "answer",
      key: "answer",
      name: "Return decision",
      pieceName,
      pieceVersion,
      actionName: "stop",
      config: {
        responseType: "json",
        status: 200,
        body: {
          reportId: "{{trigger.payload.body.reportId}}",
          decision: "{{steps.review.output.body.decision}}",
        },
      },
      propertySettings: [{ prop: "body", mode: "EXPRESSION" }],
    }),
    actions.addEdge({
      id: "wait",
      from: "request",
      to: "review",
      port: "next",
    }),
    actions.addEdge({
      id: "finish",
      from: "review",
      to: "answer",
      port: "next",
    }),
    actions.publishWorkflow({ publishedAt: new Date().toISOString() }),
    actions.setWorkflowStatus({ status: "ENABLED" }),
  ];
}
