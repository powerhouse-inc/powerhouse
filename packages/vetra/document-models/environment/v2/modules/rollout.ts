/**
 * What Labs records while it rolls a version out. These operations are
 * dispatched by the backend, never by a person.
 *
 *   IDLE -> DUMPING -> APPLYING -> IDLE            a rollout that succeeds
 *   APPLYING -> REVERTING -> IDLE                  one that fails, with a version to go back to
 *   DUMPING | APPLYING -> IDLE                     one that fails before anything changed, or with nothing to go back to
 */
import { ph } from "document-model";
import { isImage, isImageTag, isVersion } from "../../patterns.js";
import { environmentModel, MAX_TEXT_LENGTH } from "../definition.js";

const cut = (s: string) => s.slice(0, MAX_TEXT_LENGTH);

export const environmentRollout = environmentModel.module("rollout", {
  operations: ({ global }) => ({
    beginRollout: global({
      input: ph.input({
        fields: {
          version: ph.String({ required: true }),
          image: ph.String({ required: true }),
          withDump: ph.Boolean({ required: true }),
          at: ph.DateTime({ required: true }),
        },
      }),
      errors: {
        RolloutUnderWay: { code: "ROLLOUT_UNDER_WAY" },
        InvalidInput: { code: "INVALID_INPUT" },
      },
      reduce(state, input, { errors }) {
        if (state.rollout.phase !== "IDLE")
          throw new errors.RolloutUnderWay("A rollout is already under way.");
        // A preview's "version" is the tag of its image; everyone else's is a released version.
        if (
          state.preview != null
            ? !isImageTag(input.version)
            : !isVersion(input.version)
        )
          throw new errors.InvalidInput(
            `${JSON.stringify(input.version)} is not a version.`,
          );
        if (!isImage(input.image))
          throw new errors.InvalidInput(
            `${JSON.stringify(input.image)} is not an image.`,
          );
        state.rollout.target = { version: input.version, image: input.image };
        state.rollout.phase = input.withDump ? "DUMPING" : "APPLYING";
        state.rollout.phaseSince = input.at;
        state.rollout.waitingFor = null;
      },
    }),

    dumpDone: global({
      input: ph.input({ fields: { at: ph.DateTime({ required: true }) } }),
      errors: { WrongPhase: { code: "WRONG_PHASE" } },
      reduce(state, input, { errors }) {
        if (state.rollout.phase !== "DUMPING")
          throw new errors.WrongPhase("There is no dump under way.");
        state.rollout.phase = "APPLYING";
        state.rollout.phaseSince = input.at;
      },
    }),

    rolloutSucceeded: global({
      input: ph.input({ fields: { at: ph.DateTime({ required: true }) } }),
      errors: { WrongPhase: { code: "WRONG_PHASE" } },
      reduce(state, input, { errors }) {
        if (state.rollout.phase !== "APPLYING" || state.rollout.target == null)
          throw new errors.WrongPhase("Right now nothing is being rolled out.");
        state.rollout.running = state.rollout.target;
        state.rollout.target = null;
        state.rollout.failed = null;
        state.rollout.phase = "IDLE";
        state.rollout.phaseSince = input.at;
      },
    }),

    rolloutFailed: global({
      input: ph.input({
        fields: {
          message: ph.String({ required: true }),
          at: ph.DateTime({ required: true }),
        },
      }),
      errors: { WrongPhase: { code: "WRONG_PHASE" } },
      reduce(state, input, { errors }) {
        const { phase, target, running } = state.rollout;
        if ((phase !== "DUMPING" && phase !== "APPLYING") || target == null)
          throw new errors.WrongPhase("Right now nothing is being rolled out.");
        state.rollout.failed = {
          version: target.version,
          message: cut(input.message),
          at: input.at,
        };
        state.rollout.followPaused = true;
        state.rollout.phaseSince = input.at;
        if (phase === "APPLYING" && running != null) {
          // Something changed, and there is a version to go back to.
          state.rollout.phase = "REVERTING";
          state.rollout.target = {
            version: running.version,
            image: running.image,
          };
        } else {
          state.rollout.phase = "IDLE";
          state.rollout.target = null;
        }
      },
    }),

    revertSucceeded: global({
      input: ph.input({ fields: { at: ph.DateTime({ required: true }) } }),
      errors: { WrongPhase: { code: "WRONG_PHASE" } },
      reduce(state, input, { errors }) {
        if (state.rollout.phase !== "REVERTING")
          throw new errors.WrongPhase(
            "The environment is not going back to a version.",
          );
        state.rollout.phase = "IDLE";
        state.rollout.target = null;
        state.rollout.phaseSince = input.at;
      },
    }),

    revertFailed: global({
      input: ph.input({
        fields: {
          message: ph.String({ required: true }),
          at: ph.DateTime({ required: true }),
        },
      }),
      errors: { WrongPhase: { code: "WRONG_PHASE" } },
      reduce(state, input, { errors }) {
        if (state.rollout.phase !== "REVERTING")
          throw new errors.WrongPhase(
            "The environment is not going back to a version.",
          );
        if (state.rollout.failed != null)
          state.rollout.failed.message = cut(
            `${state.rollout.failed.message}; going back failed too: ${input.message}`,
          );
        state.rollout.phase = "IDLE";
        state.rollout.target = null;
        state.rollout.phaseSince = input.at;
      },
    }),

    resumeFollowing: global({
      input: ph.input({ fields: {} }),
      reduce(state) {
        state.rollout.followPaused = false;
      },
    }),

    setWaitingFor: global({
      input: ph.input({ fields: { text: ph.String() } }),
      reduce(state, input) {
        state.rollout.waitingFor = input.text == null ? null : cut(input.text);
      },
    }),
  }),
});
