import {
  AddJobStepInput,
  problemSheetModel,
  RemoveJobStepInput,
  ReorderJobStepsInput,
  UpdateJobStepInput,
} from "../definition.js";
import { DuplicateJobStepIdError, JobStepNotFoundError } from "../errors.js";

import { insertItem, reorderById } from "../reorder.js";

export const problemSheetJobSteps = problemSheetModel.module("job_steps", {
  description: "Manage the ordered steps of the core job.",
  operations: (scopes) => ({
    addJobStep: scopes.global({
      description:
        "Add a step to the core job, optionally before another step.",
      input: AddJobStepInput,
      errors: [DuplicateJobStepIdError],
      reduce(state, input) {
        if (state.coreJobSteps.some((s) => s.id === input.id)) {
          throw new DuplicateJobStepIdError(
            `Job step ${input.id} already exists.`,
          );
        }
        insertItem(
          state.coreJobSteps,
          {
            id: input.id,
            name: input.name,
            category: input.category,
            description: input.description ?? null,
          },
          input.insertBefore ?? null,
        );
      },
    }),
    updateJobStep: scopes.global({
      description: "Update a core job step.",
      input: UpdateJobStepInput,
      errors: [JobStepNotFoundError],
      reduce(state, input) {
        const step = state.coreJobSteps.find((s) => s.id === input.id);
        if (!step) {
          throw new JobStepNotFoundError(`Job step ${input.id} not found.`);
        }
        if (input.name) step.name = input.name;
        if (input.category) step.category = input.category;
        if (input.description) step.description = input.description;
      },
    }),
    removeJobStep: scopes.global({
      description: "Remove a core job step.",
      input: RemoveJobStepInput,
      reduce(state, input) {
        const index = state.coreJobSteps.findIndex((s) => s.id === input.id);
        if (index === -1) {
          throw new JobStepNotFoundError(`Job step ${input.id} not found.`);
        }
        state.coreJobSteps.splice(index, 1);
      },
    }),
    reorderJobSteps: scopes.global({
      description:
        "Reorder core job steps by moving the given ids before an anchor (or to the end when null).",
      input: ReorderJobStepsInput,
      reduce(state, input) {
        for (const id of input.ids) {
          if (!state.coreJobSteps.some((s) => s.id === id)) {
            throw new JobStepNotFoundError(`Job step ${id} not found.`);
          }
        }
        reorderById(state.coreJobSteps, input.ids, input.insertBefore ?? null);
      },
    }),
  }),
});
