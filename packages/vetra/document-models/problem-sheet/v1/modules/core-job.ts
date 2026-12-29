import {
  ClearCoreJobInput,
  problemSheetModel,
  SetCoreJobInput,
  UpdateCoreJobInput,
} from "../definition.js";
import { CoreJobNotSetError } from "../errors.js";

export const problemSheetCoreJob = problemSheetModel.module("core_job", {
  description:
    "Define, refine, and clear the single core functional job statement.",
  operations: (scopes) => ({
    setCoreJob: scopes.global({
      description: "Set the core job statement, replacing any existing one.",
      input: SetCoreJobInput,
      reduce(state, input) {
        state.coreJob = {
          motivation: input.motivation,
          verb: input.verb,
          object: input.object,
          clarifier: input.clarifier ?? null,
        };
      },
    }),
    updateCoreJob: scopes.global({
      description: "Update fields of the existing core job statement.",
      input: UpdateCoreJobInput,
      errors: [CoreJobNotSetError],
      reduce(state, input) {
        if (!state.coreJob) {
          throw new CoreJobNotSetError("No core job statement to update.");
        }
        if (input.motivation) state.coreJob.motivation = input.motivation;
        if (input.verb) state.coreJob.verb = input.verb;
        if (input.object) state.coreJob.object = input.object;
        if (input.clarifier) state.coreJob.clarifier = input.clarifier;
      },
    }),
    clearCoreJob: scopes.global({
      description: "Clear the core job statement (a pivot).",
      input: ClearCoreJobInput,
      reduce(state) {
        state.coreJob = null;
      },
    }),
  }),
});
