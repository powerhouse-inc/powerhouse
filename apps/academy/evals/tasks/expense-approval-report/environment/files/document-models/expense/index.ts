import {
  defineDocumentModel,
  defineDocumentModelFamily,
  materialize,
  ph,
} from "document-model";

const model = defineDocumentModel({
  id: "finance/expense",
  name: "Expense",
  description: "One trip reimbursement.",
  extension: ".expense",
  version: 1,
  author: { name: "Finance", website: null },
  scopes: {
    global: {
      schema: ph.object("ExpenseState", {
        fields: {
          status: ph.String({ required: true }),
          amountCents: ph.Int({ required: true }),
          receipt: ph.AttachmentRef(),
        },
      }),
      initialValue: { status: "DRAFT", amountCents: 0, receipt: null },
    },
  },
});
const claims = model.module("claims", {
  operations: ({ global }) => ({
    attachReceipt: global({
      input: { file: ph.AttachmentRef({ required: true }) },
      reduce(state, { file }) {
        state.receipt = file;
      },
    }),
    submitClaim: global({
      input: { amountCents: ph.Int({ required: true }) },
      reduce(state, { amountCents }) {
        if (state.status !== "DRAFT" || !state.receipt)
          throw new Error("An unsubmitted receipt is required");
        state.amountCents = amountCents;
        state.status = "PENDING";
      },
    }),
    recordDecision: global({
      input: { decision: ph.String({ required: true }) },
      reduce(state, { decision }) {
        if (state.status !== "PENDING")
          throw new Error("Expense is not awaiting review");
        if (decision !== "Approve" && decision !== "Reject")
          throw new Error("Unknown decision");
        state.status = decision === "Approve" ? "APPROVED" : "REJECTED";
      },
    }),
  }),
});
export const Expense = materialize(
  defineDocumentModelFamily({
    versions: [model.version({ modules: [claims] })],
    upgradeManifest: {
      documentType: "finance/expense",
      latestVersion: 1,
      supportedVersions: [1] as const,
      upgrades: {},
    },
  }),
).at(1);
