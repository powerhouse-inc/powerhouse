import type { createAttachmentClient } from "@powerhousedao/reactor-attachments/client";
import type { ActionOf, GlobalStateOf } from "document-model";
import { Expense } from "../document-models/expense/index.js";

export type ClaimSession = {
  reportId: string;
  webhook: string;
  attachments: ReturnType<typeof createAttachmentClient>;
  dispatch: (action: ActionOf<typeof Expense>) => Promise<void>;
  read: () => Promise<GlobalStateOf<typeof Expense>>;
};

export function saveReceipt(
  _session: ClaimSession,
  _file: File,
): Promise<void> {
  return Promise.reject(new Error("Receipt storage has not been connected"));
}

export function openReceipt(_session: ClaimSession): Promise<Blob> {
  return Promise.reject(new Error("No receipt preview"));
}

export async function submitExpense(
  session: ClaimSession,
  file: File,
  amountCents: number,
): Promise<string> {
  await saveReceipt(session, file);
  await session.dispatch(Expense.actions.submitClaim({ amountCents }));
  throw new Error("Manager review has not been connected");
}
