import { defineDocumentModel, materialize, ph } from "document-model";
import type { Assignment } from "./fixture.js";

const v2 = defineDocumentModel({
  name: "Assignment",
  id: "test/assignment",
  description: "",
  author: { name: "Test" },
  extension: "task",
  version: 2,
  scopes: {
    global: {
      schema: ph.object("AssignmentState", {
        fields: {
          label: ph.String({ required: true }),
          priority: ph.Int({ required: true }),
          notes: ph.String(),
        },
      }),
      initialValue: { label: "new", priority: 0, notes: null },
    },
  },
});
const rename = v2.module("editing", {
  operations: ({ global }) => ({
    rename: global({
      input: { label: ph.String({ required: true }) },
      reduce(state, input) {
        state.label = input.label;
      },
    }),
  }),
});
export const AssignmentV2 = materialize(
  v2.version({
    modules: [rename],
    indexes: ({ doc, index }) => ({
      byLabel: index(doc.state.global.label).include({
        priority: doc.state.global.priority,
      }),
    }),
  }),
);

type AssignmentDocument = ReturnType<typeof Assignment.utils.createDocument>;
export function multiply(doc: AssignmentDocument): AssignmentDocument {
  const global = doc.state.global;
  return {
    ...doc,
    state: {
      ...doc.state,
      global: { ...global, priority: global.priority * 100 },
    },
  };
}
