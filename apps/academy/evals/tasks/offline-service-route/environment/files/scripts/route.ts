import { getFullReactorClient } from "@powerhousedao/reactor-browser";
import type { DocumentOf } from "document-model";
import { WorkOrder } from "../document-models/work-order/index.js";

function device() {
  const client = getFullReactorClient();
  if (!client) throw new Error("The device reactor is not ready");
  return client;
}

export function openWorkOrder(workOrderId: string) {
  return device().read.get<DocumentOf<typeof WorkOrder>>(workOrderId);
}

export async function prepareRoute(
  driveUrl: string,
  _workOrderId: string,
): Promise<void> {
  const response = await fetch(driveUrl);
  if (!response.ok) throw new Error("The depot is not available");
}

export async function completeVisit(
  workOrderId: string,
  text: string,
): Promise<void> {
  const write = await device().write.execute(workOrderId, "main", [
    WorkOrder.actions.addCompletionNote({ text }),
  ]);
  await write.readable;
}
