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

export async function saveReceipt(session: ClaimSession, file: File) {
  const preprocessed = await session.attachments.preprocess(file, {
    documentId: session.reportId,
  });
  await session.dispatch(
    Expense.actions.attachReceipt({ file: preprocessed.ref }),
  );
  await session.attachments.upload({ preprocessed });
}

export async function openReceipt(session: ClaimSession) {
  const { receipt } = await session.read();
  if (!receipt) throw new Error("Expense has no receipt");
  const { blob } = await session.attachments.downloadBlob({
    documentId: session.reportId,
    ref: receipt,
  });
  return blob;
}

export async function submitExpense(
  session: ClaimSession,
  file: File,
  amountCents: number,
) {
  await saveReceipt(session, file);
  await session.dispatch(Expense.actions.submitClaim({ amountCents }));
  const response = await fetch(session.webhook, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ reportId: session.reportId }),
  });
  if (!response.ok)
    throw new Error(`Review request failed (${response.status})`);
  const { resumeUrl } = await response.json();
  return resumeUrl;
}
