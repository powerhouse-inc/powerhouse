// A consumer's models. Their declaration emit is checked, and use.ts
// type-checks against that emit on TypeScript 7 and 5.9.
import { defineDocumentModel, materialize, ph } from "document-model";

const author = { name: "Consumer" };

const TaskState = ph.object("TaskState", {
  fields: {
    title: ph.String(),
    done: ph.Boolean({ required: true }),
    tags: ph.list(ph.String()),
  },
});

export const tasks = defineDocumentModel({
  id: "consumer/tasks",
  name: "Tasks",
  description: "",
  extension: "tasks",
  version: 1,
  author,
  scopes: {
    global: {
      schema: TaskState,
      initialValue: { title: null, done: false, tags: null },
    },
    local: {
      schema: ph.object("TaskLocalState", { fields: { note: ph.String() } }),
      initialValue: { note: null },
    },
  },
});

const main = tasks.module("main", {
  operations: ({ global }) => ({
    clear: global({
      reduce(state) {
        state.title = null;
      },
    }),
    reset: global({ input: {}, reduce() {} }),
  }),
});

type Builders = Parameters<Parameters<typeof tasks.module>[1]["operations"]>[0];

/** Operations that several modules share. */
export const sharedOperations = ({ global }: Builders) => ({
  finish: global({
    input: { title: ph.String({ required: true }) },
    reduce(state, input) {
      state.title = input.title;
      state.done = true;
    },
  }),
  reopen: global({
    reduce(state) {
      state.done = false;
    },
  }),
});

const shared = tasks.module("shared", {
  operations: (builders) => sharedOperations(builders),
});

export const Tasks = materialize(tasks.version({ modules: [main, shared] }));

export const drive = defineDocumentModel({
  id: "powerhouse/reactor-drive",
  name: "Drive",
  description: "",
  extension: "drive",
  version: 1,
  author,
  scopes: {
    global: {
      schema: ph.object("DriveState", { fields: { icon: ph.String() } }),
      initialValue: { icon: null },
    },
  },
});

const folders = drive.module("folders", {
  operations: ({ document }) => ({
    addFolder: document({ input: { name: ph.String({ required: true }) } }),
  }),
});

export const Drive = materialize(drive.version({ modules: [folders] }));
