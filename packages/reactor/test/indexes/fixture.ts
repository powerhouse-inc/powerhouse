import { defineDocumentModel, materialize, ph } from "document-model";
import { ReactorBuilder } from "../../src/core/reactor-builder.js";
import { ReactorClientBuilder } from "../../src/core/reactor-client-builder.js";
import { TestP256Signer } from "../utils/p256-signer.js";

const task = defineDocumentModel({
  name: "Assignment",
  id: "test/assignment",
  description: "",
  author: { name: "Test" },
  extension: "task",
  version: 1,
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
const tasks = task.module("assignment", {
  operations: ({ global }) => ({
    updateTask: global({
      input: {
        label: ph.String({ required: true }),
        priority: ph.Int({ required: true }),
      },
      reduce(state, input) {
        state.label = input.label;
        state.priority = input.priority;
      },
    }),
    setNotes: global({
      input: { notes: ph.String() },
      reduce(state, input) {
        state.notes = input.notes ?? null;
      },
    }),
  }),
});
export function withoutIndexes() {
  return materialize(task.version({ modules: [tasks] }));
}

export const Assignment = materialize(
  task.version({
    modules: [tasks],
    indexes: ({ doc, index }) => ({
      byLabel: index(doc.state.global.label).include({
        priority: doc.state.global.priority,
      }),
      byPriority: index([
        doc.state.global.priority,
        doc.state.global.label,
      ]).order(["desc", "asc"]),
      confidential: index(doc.state.global.notes).access({ audience: "team" }),
    }),
  }),
);

export async function build(builder = new ReactorBuilder()) {
  const signer = (await TestP256Signer.create()).asISigner();
  return new ReactorClientBuilder()
    .withSigner(signer)
    .withReactorBuilder(builder.withDocumentModelSources([Assignment]))
    .buildModule();
}
