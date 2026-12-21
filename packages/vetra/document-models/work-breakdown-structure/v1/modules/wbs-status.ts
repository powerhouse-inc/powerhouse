import {
  ActivateWbsInput,
  ArchiveWbsInput,
  CompleteWbsInput,
  ReopenWbsInput,
  workBreakdownStructureModel,
} from "../definition.js";
import { InvalidWbsTransitionError, TasksNotCompleteError } from "../errors.js";
import type { SourceOf } from "document-model";
import type * as declared from "../definition.js";

type WbsStatus = SourceOf<typeof declared.WbsStatus>;

function assertWbs(
  current: WbsStatus,
  allowed: WbsStatus[],
  transition: string,
): void {
  if (!allowed.includes(current)) {
    throw new InvalidWbsTransitionError(
      `Cannot ${transition} from status ${current}.`,
    );
  }
}

export const workBreakdownStructureWbsStatus =
  workBreakdownStructureModel.module("wbs_status", {
    description: "Named WBS planning-status transitions.",
    operations: (scopes) => ({
      activateWbs: scopes.global({
        description: "Move the WBS from DRAFT to ACTIVE.",
        input: ActivateWbsInput,
        errors: [InvalidWbsTransitionError],
        reduce(state) {
          assertWbs(state.status, ["DRAFT"], "activate");
          state.status = "ACTIVE";
        },
      }),
      completeWbs: scopes.global({
        description:
          "Move an ACTIVE WBS to COMPLETE; requires all tasks DONE or DROPPED.",
        input: CompleteWbsInput,
        errors: [TasksNotCompleteError],
        reduce(state) {
          assertWbs(state.status, ["ACTIVE"], "complete");
          const incomplete = state.tasks.some(
            (t) => t.status !== "DONE" && t.status !== "DROPPED",
          );
          if (incomplete) {
            throw new TasksNotCompleteError(
              "All tasks must be DONE or DROPPED before the WBS can be completed.",
            );
          }
          state.status = "COMPLETE";
        },
      }),
      archiveWbs: scopes.global({
        description: "Archive the WBS.",
        input: ArchiveWbsInput,
        reduce(state) {
          assertWbs(state.status, ["DRAFT", "ACTIVE", "COMPLETE"], "archive");
          state.status = "ARCHIVED";
        },
      }),
      reopenWbs: scopes.global({
        description: "Reopen a COMPLETE or ARCHIVED WBS to ACTIVE.",
        input: ReopenWbsInput,
        reduce(state) {
          assertWbs(state.status, ["COMPLETE", "ARCHIVED"], "reopen");
          state.status = "ACTIVE";
        },
      }),
    }),
  });
