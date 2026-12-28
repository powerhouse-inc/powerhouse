import {
  createAction,
  PieceAuth,
  Property,
} from "@powerhousedao/pieces-framework";

export const accountingAuth = PieceAuth.None();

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
  run({ propsValue }) {
    return Promise.resolve({ invoiceId: propsValue.invoiceId, amountCents: 0 });
  },
});
