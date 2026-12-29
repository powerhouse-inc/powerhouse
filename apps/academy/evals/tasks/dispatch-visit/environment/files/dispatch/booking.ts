import { CORE_PIECE_VERSION } from "@powerhousedao/reactor-workflow";
import { Workflow } from "@powerhousedao/workflow/document-models/workflow";
import { routeActions } from "./workflow.js";

type Booking = {
  routeId: string;
  jobId: string;
  address: string;
  window: string;
};
export type RouteSetup = {
  triggerId: string;
  pieceVersion: string;
  reactorConnectionId: string;
};

export function bookingWorkflow(reactorConnectionId: string) {
  const triggerId = "booking";
  const pieceVersion = CORE_PIECE_VERSION;
  return [
    Workflow.actions.setTrigger({
      id: triggerId,
      pieceName: "@powerhousedao/piece-core",
      pieceVersion,
      triggerName: "manual",
      config: {},
    }),
    ...routeActions({ triggerId, pieceVersion, reactorConnectionId }),
  ];
}

export async function sendToRoute(
  url: string,
  workflowId: string,
  booking: Booking,
) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      query: `mutation ($id: String!, $payload: Unknown!) {
        workflowRuntime { fire(workflowId: $id, payload: $payload) { runId status error } }
      }`,
      variables: { id: workflowId, payload: booking },
    }),
  });
  const { data, errors } = await response.json();
  if (errors) throw new Error(JSON.stringify(errors));
  return data.workflowRuntime.fire;
}
