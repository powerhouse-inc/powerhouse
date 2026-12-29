import { ph } from "document-model";
import { workflowModel } from "../definition.js";
import { NothingPublishedError } from "../errors.js";
import { cloneJson } from "../helpers.js";

export const workflowPublishing = workflowModel.module("publishing", {
  description: "Draft versus published snapshot of the workflow.",
  operations: ({ global }) => ({
    publishWorkflow: global({
      description:
        "Snapshots the draft trigger, steps, edges, variables and policy into published at the current version.",
      input: { publishedAt: ph.DateTime({ required: true }) },
      reduce(state, input) {
        state.published = cloneJson({
          version: state.version,
          publishedAt: input.publishedAt,
          trigger: state.trigger,
          steps: state.steps,
          edges: state.edges,
          variables: state.variables,
          policy: state.policy,
        });
      },
    }),
    revertToPublished: global({
      description:
        "Replaces the draft with the published snapshot and resets version to published.version.",
      input: { _: ph.Boolean() },
      errors: [NothingPublishedError],
      reduce(state) {
        if (!state.published) {
          throw new NothingPublishedError("Workflow has never been published");
        }
        const snapshot = cloneJson(state.published);
        state.trigger = snapshot.trigger;
        state.steps = snapshot.steps;
        state.edges = snapshot.edges;
        state.variables = snapshot.variables;
        state.policy = snapshot.policy;
        state.version = snapshot.version;
      },
    }),
  }),
});
