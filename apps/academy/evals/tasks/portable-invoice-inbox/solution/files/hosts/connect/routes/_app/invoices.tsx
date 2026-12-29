import { createFileRoute } from "@tanstack/react-router";
import { InvoiceInbox } from "../-views.js";

export const Route = createFileRoute("/_app/invoices")({
  staticData: { nav: { label: "Inbox", order: 20 } },
  component: InvoiceInbox,
});
