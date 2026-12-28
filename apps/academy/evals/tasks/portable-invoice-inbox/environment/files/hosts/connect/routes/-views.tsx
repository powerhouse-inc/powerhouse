import { useState } from "react";

const invoices = [
  { id: "INV-158", amount: "$180.00" },
  { id: "INV-244", amount: "$460.00" },
];

export function InvoiceInbox() {
  const [current, setCurrent] = useState(invoices[0]);
  return (
    <section>
      <h1>Invoice Inbox</h1>
      {invoices.map((invoice) => (
        <button key={invoice.id} onClick={() => setCurrent(invoice)}>
          {invoice.id}
        </button>
      ))}
      <output aria-label="Amount due">{current.amount}</output>
    </section>
  );
}

export function InvoiceNotifications() {
  const [email, setEmail] = useState(false);
  return (
    <label>
      <input
        type="checkbox"
        checked={email}
        onChange={(e) => setEmail(e.target.checked)}
      />
      Email me when an invoice arrives
    </label>
  );
}
