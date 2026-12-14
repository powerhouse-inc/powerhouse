/**
 * The preview of a pull request: an environment its repository's workflow
 * opens, moves to each new push and closes. Dispatched by the backend, on the
 * workflow's word, never by a person.
 *
 * A preview runs the image the workflow pushed for the pull request's commit
 * (`pr-<n>-<sha7>`), small, on the shared database server, and every member
 * of the install may enter it. It is owned by whoever connected the
 * repository.
 */
import { ph } from "document-model";
import {
  DESKTOP_HOST,
  DESKTOP_IS_NO_ENVIRONMENT,
  isAddress,
  isBranch,
  isCommit,
  isHostName,
  isImageTag,
  isPackageName,
  isPullRequest,
  isRepository,
} from "../../patterns.js";
import { environmentModel } from "../definition.js";
import { nameProblem } from "./lifecycle.js";

/** Why this is not a push of a pull request, or null when it is. */
function pushProblem(input: {
  tag: string;
  branch: string;
  commit: string;
}): string | null {
  if (!isImageTag(input.tag))
    return `${JSON.stringify(input.tag)} is not the tag of an image.`;
  if (!isBranch(input.branch))
    return `${JSON.stringify(input.branch)} is not a branch.`;
  if (!isCommit(input.commit))
    return `${JSON.stringify(input.commit)} is not a commit: write it out in full, 40 hex digits.`;
  return null;
}

export const environmentPreview = environmentModel.module("preview", {
  operations: ({ global }) => ({
    createPreview: global({
      input: ph.input({
        fields: {
          name: ph.String({ required: true }),
          subdomain: ph.String({ required: true }),
          owner: ph.String({ required: true }),
          package: ph.String({ required: true }),
          host: ph.String({ required: true }),
          tag: ph.String({ required: true }),
          repository: ph.String({ required: true }),
          pullRequest: ph.Int({ required: true }),
          branch: ph.String({ required: true }),
          commit: ph.String({ required: true }),
          at: ph.DateTime({ required: true }),
        },
      }),
      errors: {
        AlreadyCreated: { code: "ALREADY_CREATED" },
        InvalidInput: { code: "INVALID_INPUT" },
      },
      reduce(state, input, { errors }) {
        if (state.name !== "")
          throw new errors.AlreadyCreated(
            `This environment is already created, as ${state.name}.`,
          );
        const owner = input.owner.toLowerCase();
        const named = nameProblem(input.name, input.subdomain);
        if (named !== null) throw new errors.InvalidInput(named);
        if (!isAddress(owner))
          throw new errors.InvalidInput(
            `${JSON.stringify(input.owner)} is not an address.`,
          );
        if (!isPackageName(input.package))
          throw new errors.InvalidInput(
            `${JSON.stringify(input.package)} is not a package name.`,
          );
        if (!isHostName(input.host))
          throw new errors.InvalidInput(
            `${JSON.stringify(input.host)} is not a host name.`,
          );
        if (input.host === DESKTOP_HOST)
          throw new errors.InvalidInput(DESKTOP_IS_NO_ENVIRONMENT);
        if (!isRepository(input.repository))
          throw new errors.InvalidInput(
            `${JSON.stringify(input.repository)} is not a repository.`,
          );
        if (!isPullRequest(input.pullRequest))
          throw new errors.InvalidInput(
            `${JSON.stringify(input.pullRequest)} is not the number of a pull request.`,
          );
        const problem = pushProblem(input);
        if (problem !== null) throw new errors.InvalidInput(problem);

        state.name = input.name;
        state.subdomain = input.subdomain;
        state.owner = owner;
        state.app = { package: input.package, host: input.host };
        state.follow = { kind: "IMAGE", value: input.tag };
        // Small and on the shared server, with an empty database of its own.
        state.size = "SMALL";
        state.dedicatedDatabase = false;
        // Every member may look at a pull request's work; nobody outside.
        state.access = "PUBLIC";
        state.preview = {
          repository: input.repository,
          pullRequest: input.pullRequest,
          branch: input.branch,
          commit: input.commit,
          pushedAt: input.at,
        };
        state.sync = { pending: true, error: null, since: input.at };
      },
    }),

    movePreview: global({
      input: ph.input({
        fields: {
          tag: ph.String({ required: true }),
          branch: ph.String({ required: true }),
          commit: ph.String({ required: true }),
          at: ph.DateTime({ required: true }),
        },
      }),
      errors: {
        NotAPreview: { code: "NOT_A_PREVIEW" },
        InvalidInput: { code: "INVALID_INPUT" },
      },
      reduce(state, input, { errors }) {
        if (state.preview == null)
          throw new errors.NotAPreview(
            "This environment is not the preview of a pull request.",
          );
        const problem = pushProblem(input);
        if (problem !== null) throw new errors.InvalidInput(problem);
        state.follow = { kind: "IMAGE", value: input.tag };
        state.preview.branch = input.branch;
        state.preview.commit = input.commit;
        state.preview.pushedAt = input.at;
        // A new push is also saying: try again.
        state.rollout.followPaused = false;
      },
    }),
  }),
});
