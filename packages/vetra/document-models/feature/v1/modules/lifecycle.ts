import {
  ArchiveFeatureInput,
  ClearPromotionInput,
  CommitFeatureInput,
  featureModel,
  ParkFeatureInput,
  PromoteToSpecInput,
  ReopenFeatureInput,
  StartEvaluationInput,
} from "../definition.js";
import { InvalidStatusTransitionError } from "../errors.js";
import type { SourceOf } from "document-model";
import type * as declared from "../definition.js";

type FeatureStatus = SourceOf<typeof declared.FeatureStatus>;

function assertSource(
  current: FeatureStatus,
  allowed: FeatureStatus[],
  transition: string,
): void {
  if (!allowed.includes(current)) {
    throw new InvalidStatusTransitionError(
      `Cannot ${transition} from status ${current}.`,
    );
  }
}

export const featureLifecycle = featureModel.module("lifecycle", {
  description: "Named status transitions and the promotion-to-spec event.",
  operations: (scopes) => ({
    startEvaluation: scopes.global({
      description: "Move from PROPOSED to EVALUATING.",
      input: StartEvaluationInput,
      errors: [InvalidStatusTransitionError],
      reduce(state) {
        assertSource(state.status, ["PROPOSED"], "start evaluation");
        state.status = "EVALUATING";
      },
    }),
    commitFeature: scopes.global({
      description: "Move from PROPOSED or EVALUATING to COMMITTED.",
      input: CommitFeatureInput,
      reduce(state) {
        assertSource(state.status, ["PROPOSED", "EVALUATING"], "commit");
        state.status = "COMMITTED";
      },
    }),
    promoteToSpec: scopes.global({
      description:
        "Promote a COMMITTED feature to IN_SPEC, recording the promotion event.",
      input: PromoteToSpecInput,
      reduce(state, input) {
        assertSource(state.status, ["COMMITTED"], "promote to spec");
        state.status = "IN_SPEC";
        state.promotion = {
          promotedAt: input.promotedAt,
          promotedBy: input.promotedBy ?? null,
          rationale: input.rationale ?? null,
        };
      },
    }),
    archiveFeature: scopes.global({
      description:
        "Archive the feature, optionally recording a reason in notes.",
      input: ArchiveFeatureInput,
      reduce(state, input) {
        assertSource(
          state.status,
          ["PROPOSED", "EVALUATING", "COMMITTED", "IN_SPEC", "PARKED"],
          "archive",
        );
        state.status = "ARCHIVED";
        if (input.reason) state.notes = input.reason;
      },
    }),
    parkFeature: scopes.global({
      description:
        "Park the feature for a later cycle, optionally recording a reason in notes.",
      input: ParkFeatureInput,
      reduce(state, input) {
        assertSource(
          state.status,
          ["PROPOSED", "EVALUATING", "COMMITTED", "IN_SPEC"],
          "park",
        );
        state.status = "PARKED";
        if (input.reason) state.notes = input.reason;
      },
    }),
    reopenFeature: scopes.global({
      description: "Reopen an ARCHIVED or PARKED feature back to PROPOSED.",
      input: ReopenFeatureInput,
      reduce(state) {
        assertSource(state.status, ["ARCHIVED", "PARKED"], "reopen");
        state.status = "PROPOSED";
      },
    }),
    clearPromotion: scopes.global({
      description: "Clear the promotion event.",
      input: ClearPromotionInput,
      reduce(state) {
        state.promotion = null;
      },
    }),
  }),
});
