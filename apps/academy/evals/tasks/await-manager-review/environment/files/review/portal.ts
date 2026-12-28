import { CORE_PIECE_VERSION } from "@powerhousedao/reactor-workflow";
import { Workflow } from "@powerhousedao/workflow/document-models/workflow";
import { reviewActions } from "./workflow.js";

export function portalWorkflow() {
  const actions = Workflow.actions;
  return [
    actions.setWorkflowName({ name: "Expense review" }),
    actions.setPolicy({ concurrency: "PARALLEL", maxParallelRuns: 8 }),
    actions.setTrigger({
      id: "request",
      pieceName: "@powerhousedao/piece-core",
      pieceVersion: CORE_PIECE_VERSION,
      triggerName: "webhook",
      config: { methods: "POST", scheme: "none", responseMode: "sync" },
    }),
    ...reviewActions(CORE_PIECE_VERSION),
  ];
}

function post(url: string, body: Record<string, string>) {
  return fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
}

export function requestReview(webhook: string, reportId: string) {
  return post(webhook, { reportId });
}

export function decide(resumeUrl: string, decision: "Approve" | "Reject") {
  return post(`${resumeUrl}/sync`, { decision });
}
