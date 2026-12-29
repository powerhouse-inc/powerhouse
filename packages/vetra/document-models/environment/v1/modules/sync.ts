/**
 * Whether the install's git repository holds the environment as this document
 * describes it. Dispatched by the backend's reconciler.
 */
import { ph } from "document-model";
import { environmentModel, MAX_TEXT_LENGTH } from "../definition.js";

export const environmentSync = environmentModel.module("sync", {
  operations: ({ global }) => ({
    syncPending: global({
      input: ph.input({ fields: { at: ph.DateTime({ required: true }) } }),
      reduce(state, input) {
        if (!state.sync.pending)
          state.sync = { pending: true, error: null, since: input.at };
      },
    }),

    syncSucceeded: global({
      input: ph.input({ fields: { at: ph.DateTime({ required: true }) } }),
      reduce(state, input) {
        state.sync = { pending: false, error: null, since: input.at };
      },
    }),

    syncFailed: global({
      input: ph.input({
        fields: {
          error: ph.String({ required: true }),
          at: ph.DateTime({ required: true }),
        },
      }),
      reduce(state, input) {
        // It has been waiting since the first change that was not written.
        const since =
          state.sync.pending && state.sync.since != null
            ? state.sync.since
            : input.at;
        state.sync = {
          pending: true,
          error: input.error.slice(0, MAX_TEXT_LENGTH),
          since,
        };
      },
    }),
  }),
});
