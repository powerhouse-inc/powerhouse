/**
 * What Labs said about the operations a builder wrote, and the address a
 * builder may change from `create` until Labs admits the environment. `judge`
 * is written by Labs; `setAddress` by a builder.
 */
import { ph } from "document-model";
import { previewNameProblem } from "../../patterns.js";
import { environmentModel, MAX_TEXT_LENGTH } from "../definition.js";
import { nameProblem } from "./lifecycle.js";

export const environmentAdmission = environmentModel.module("admission", {
  operations: ({ global }) => ({
    judge: global({
      input: ph.input({
        fields: {
          operationId: ph.String({ required: true }),
          accepted: ph.Boolean({ required: true }),
          admits: ph.Boolean({
            required: true,
            description: "Labs accepts the environment itself: it is admitted.",
          }),
          reason: ph.String(),
          at: ph.DateTime({ required: true }),
        },
      }),
      errors: { InvalidInput: { code: "INVALID_INPUT" } },
      reduce(state, input, { errors }) {
        if (input.admits && !input.accepted)
          throw new errors.InvalidInput(
            "Only an accepted verdict admits the environment.",
          );
        const verdict = {
          operationId: input.operationId,
          accepted: input.accepted,
          reason:
            input.reason == null
              ? null
              : input.reason.slice(0, MAX_TEXT_LENGTH),
          at: input.at,
        };
        const index = state.verdicts.findIndex(
          (v) => v.operationId === input.operationId,
        );
        if (index === -1) state.verdicts.push(verdict);
        else state.verdicts[index] = verdict;
        if (input.admits) state.admitted = true;
      },
    }),

    setAddress: global({
      input: ph.input({
        fields: {
          name: ph.String({ required: true }),
          subdomain: ph.String({ required: true }),
        },
      }),
      errors: {
        NotCreated: { code: "NOT_CREATED" },
        AlreadyAdmitted: { code: "ALREADY_ADMITTED" },
        InvalidInput: { code: "INVALID_INPUT" },
      },
      reduce(state, input, { errors }) {
        // A name set before `create` would make `create` refuse the document for good.
        if (state.name === "")
          throw new errors.NotCreated("Create the environment first.");
        if (state.admitted)
          throw new errors.AlreadyAdmitted(
            `Labs has admitted this environment as ${state.name}; its name and subdomain no longer change.`,
          );
        const named =
          nameProblem(input.name, input.subdomain) ??
          previewNameProblem(input.name, input.subdomain);
        if (named !== null) throw new errors.InvalidInput(named);
        state.name = input.name;
        state.subdomain = input.subdomain;
      },
    }),
  }),
});
