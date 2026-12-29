import { defineDocumentModel, ph } from "document-model";

const message = ph.object("ProjectMessage", {
  fields: {
    role: ph.String({ required: true }),
    text: ph.String({ required: true }),
  },
});

const model = defineDocumentModel({
  id: "project/project",
  name: "Project",
  description: "A project with a saved conversation.",
  extension: ".project",
  version: 1,
  author: { name: "project", website: null },
  scopes: {
    global: {
      schema: ph.object("ProjectState", {
        fields: {
          messages: ph.list(ph.ref(message, { required: true }), {
            required: true,
          }),
        },
      }),
      initialValue: { messages: [] },
    },
  },
});

const conversation = model.module("conversation", {
  operations: ({ global }) => ({
    addTurn: global({
      input: {
        prompt: ph.String({ required: true }),
        reply: ph.String({ required: true }),
      },
      reduce(state, input) {
        state.messages.push(
          { role: "user", text: input.prompt },
          { role: "assistant", text: input.reply },
        );
      },
    }),
  }),
});

export const projectV1 = model.version({ modules: [conversation] });
