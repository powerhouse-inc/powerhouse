import { CORE_PIECE_VERSION } from "@powerhousedao/reactor-workflow";
import { Workflow } from "@powerhousedao/workflow/document-models/workflow";
import { decisionActions } from "./decision.js";

export function reviewWorkflow(reactorConnectionId: string) {
  const actions = Workflow.actions;
  const pieceVersion = CORE_PIECE_VERSION;
  const pieceName = "@powerhousedao/piece-core";
  return [
    actions.setWorkflowName({ name: "Trip expense review" }),
    actions.setPolicy({ concurrency: "PARALLEL", maxParallelRuns: 8 }),
    actions.setTrigger({
      id: "request",
      pieceName,
      pieceVersion,
      triggerName: "webhook",
      config: { methods: "POST", scheme: "none", responseMode: "sync" },
    }),
    actions.addStep({
      id: "review",
      key: "review",
      name: "Manager review",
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
    actions.addEdge({
      id: "wait",
      from: "request",
      to: "review",
      port: "next",
    }),
    ...decisionActions(pieceVersion, reactorConnectionId),
    actions.publishWorkflow({ publishedAt: new Date().toISOString() }),
    actions.setWorkflowStatus({ status: "ENABLED" }),
  ];
}

export async function decide(
  resumeUrl: string,
  decision: "Approve" | "Reject",
) {
  return fetch(`${resumeUrl}/sync`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ decision }),
    signal: AbortSignal.timeout(30_000),
  });
}
