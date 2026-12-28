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

export async function saveReceipt(
  session: ClaimSession,
  file: File,
): Promise<void> {
  throw new Error("Receipt storage has not been connected");
}

export async function openReceipt(session: ClaimSession): Promise<Blob> {
  throw new Error("No receipt preview");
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
