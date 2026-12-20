import { ph } from "document-model";
import { workflowModel, RunStatus } from "../definition.js";
import { LastTestTargetNotFoundError } from "../errors.js";
import { findStepOrTrigger } from "../helpers.js";

export const workflowRuntime = workflowModel.module("runtime", {
  description: "Denormalised run info written by the workflow runtime.",
  operations: ({ global }) => ({
    setLastRun: global({
      description: "Records the outcome of the most recent run.",
      input: {
        lastRunAt: ph.DateTime({ required: true }),
        lastRunStatus: ph.ref(RunStatus, { required: true }),
      },
      reduce(state, input) {
        state.lastRunAt = input.lastRunAt;
        state.lastRunStatus = input.lastRunStatus;
      },
    }),
    setLastTest: global({
      description:
        "Records the latest test run of a step or the trigger. Does not bump version.",
      input: {
        id: ph.OID({ required: true, description: "Step id or trigger id." }),
        runId: ph.String({ required: true }),
        testedAt: ph.DateTime({ required: true }),
      },
      errors: [LastTestTargetNotFoundError],
      reduce(state, input) {
        const target = findStepOrTrigger(state, input.id);
        if (!target) {
          throw new LastTestTargetNotFoundError("Step or trigger not found");
        }
        target.lastTest = {
          runId: input.runId,
          testedAt: input.testedAt,
        };
      },
    }),
  }),
});
