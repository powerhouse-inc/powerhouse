import { createPiece } from "@powerhousedao/pieces-framework";
import { accountingAuth, lookup } from "./lookup.js";

export const accounting = createPiece({
  displayName: "Accounting",
  description: "Look up posted invoices.",
  authors: ["ledger"],
  logoUrl: "https://ledger.example/accounting.svg",
  auth: accountingAuth,
  actions: [lookup],
  triggers: [],
});

export default accounting;
