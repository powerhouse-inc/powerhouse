import {
  createAction,
  createPiece,
  PieceAuth,
  Property,
} from "@powerhousedao/pieces-framework";

export const billTime = createAction({
  name: "bill-time",
  displayName: "Bill time",
  description: "Convert an approved time entry to an invoice line.",
  auth: PieceAuth.None(),
  requireAuth: false,
  props: {
    description: Property.ShortText({
      displayName: "Description",
      required: true,
    }),
    minutes: Property.Number({ displayName: "Minutes", required: true }),
    hourlyRateCents: Property.Number({
      displayName: "Hourly rate in cents",
      required: true,
    }),
  },
  run({ propsValue: { description, minutes, hourlyRateCents } }) {
    return Promise.resolve({
      description,
      amountCents: Math.round((minutes * hourlyRateCents) / 60),
    });
  },
});

export const billing = createPiece({
  displayName: "Billing",
  description: "Invoice approved time.",
  logoUrl: "https://ledger.example/billing.svg",
  authors: ["ledger"],
  auth: undefined,
  actions: [billTime],
  triggers: [],
});

export default billing;
