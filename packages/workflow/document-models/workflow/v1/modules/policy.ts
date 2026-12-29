import { ph } from "document-model";
import {
  workflowModel,
  ConcurrencyMode,
  SetPolicyRetryPolicyInput,
  FailureMode,
} from "../definition.js";

export const workflowPolicy = workflowModel.module("policy", {
  description: "Execution policy for runs of this workflow.",
  operations: ({ global }) => ({
    setPolicy: global({
      description: "Updates the provided fields of the execution policy.",
      input: {
        concurrency: ph.ref(ConcurrencyMode),
        maxParallelRuns: ph.Int(),
        runTimeoutSeconds: ph.Int(),
        maxSuspensionDays: ph.Int(),
        defaultRetry: ph.ref(SetPolicyRetryPolicyInput),
        onFailure: ph.ref(FailureMode),
        retainRunsDays: ph.Int(),
        journalAsDocument: ph.Boolean(),
      },
      reduce(state, input) {
        if (input.concurrency) state.policy.concurrency = input.concurrency;
        if (
          input.maxParallelRuns !== undefined &&
          input.maxParallelRuns !== null
        ) {
          state.policy.maxParallelRuns = input.maxParallelRuns;
        }
        if (
          input.runTimeoutSeconds !== undefined &&
          input.runTimeoutSeconds !== null
        ) {
          state.policy.runTimeoutSeconds = input.runTimeoutSeconds;
        }
        if (
          input.maxSuspensionDays !== undefined &&
          input.maxSuspensionDays !== null
        ) {
          state.policy.maxSuspensionDays = input.maxSuspensionDays;
        }
        if (input.defaultRetry) state.policy.defaultRetry = input.defaultRetry;
        if (input.onFailure) state.policy.onFailure = input.onFailure;
        if (
          input.retainRunsDays !== undefined &&
          input.retainRunsDays !== null
        ) {
          state.policy.retainRunsDays = input.retainRunsDays;
        }
        if (
          input.journalAsDocument !== undefined &&
          input.journalAsDocument !== null
        ) {
          state.policy.journalAsDocument = input.journalAsDocument;
        }
        state.version += 1;
      },
    }),
  }),
});
