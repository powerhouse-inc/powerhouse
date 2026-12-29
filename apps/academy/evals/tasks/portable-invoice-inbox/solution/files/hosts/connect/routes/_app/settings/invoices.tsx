import { createFileRoute } from "@tanstack/react-router";
import { InvoiceNotifications } from "../../-views.js";

export const Route = createFileRoute("/_app/settings/invoices")({
  staticData: { settings: { label: "Invoice notifications", order: 40 } },
  component: InvoiceNotifications,
});
