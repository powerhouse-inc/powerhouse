import { submitExpense, type ClaimSession } from "./submission.js";

export function ReceiptForm() {
  return (
    <form method="post" encType="multipart/form-data">
      <label>
        Receipt <input name="receipt" type="file" required />
      </label>
      <label>
        Amount in cents{" "}
        <input name="amountCents" type="number" min={1} required />
      </label>
      <button>Request review</button>
    </form>
  );
}

export async function handleReceipt(session: ClaimSession, request: Request) {
  const form = await request.formData();
  const file = form.get("receipt");
  const amountCents = Number(form.get("amountCents"));
  if (
    !(file instanceof File) ||
    !Number.isSafeInteger(amountCents) ||
    amountCents < 1
  ) {
    throw new Error("A receipt and a positive amount in cents are required");
  }
  return submitExpense(session, file, amountCents);
}
