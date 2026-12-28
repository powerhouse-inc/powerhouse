import {
  createAction,
  PieceAuth,
  Property,
} from "@powerhousedao/pieces-framework";
import { company, invoice } from "./client.js";

export const accountingAuth = PieceAuth.CustomAuth({
  displayName: "Accounting account",
  required: true,
  props: {
    baseUrl: Property.ShortText({ displayName: "Base URL", required: true }),
    apiKey: PieceAuth.SecretText({ displayName: "API key", required: true }),
  },
  async validate({ auth }) {
    try {
      await company(auth);
      return { valid: true };
    } catch {
      return {
        valid: false,
        error: "The accounting service rejected this connection.",
      };
    }
  },
  async getConnectionIdentifier({ auth }) {
    return (await company(auth)).company;
  },
});

export const lookup = createAction({
  name: "look-up-invoice",
  displayName: "Look up invoice",
  description: "Read the posted amount for this invoice.",
  auth: accountingAuth,
  props: {
    invoiceId: Property.ShortText({
      displayName: "Invoice ID",
      required: true,
    }),
  },
  async run({ auth, propsValue }) {
    return invoice(auth.props, propsValue.invoiceId);
  },
});
