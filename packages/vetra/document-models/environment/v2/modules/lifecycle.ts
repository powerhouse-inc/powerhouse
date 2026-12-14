/** Creating an environment, and the decisions about the whole of it. */
import { ph } from "document-model";
import {
  DESKTOP_HOST,
  DESKTOP_IS_NO_ENVIRONMENT,
  isAddress,
  isEnvironmentName,
  isHostName,
  isImageTag,
  isPackageName,
  isReservedSubdomain,
  isSubdomain,
  isTag,
  isVersion,
  previewNameProblem,
} from "../../patterns.js";
import { Access, environmentModel, FollowKind, Size } from "../definition.js";

/** Why this cannot be followed, or null when it can. */
export const followProblem = (
  kind: "VERSION" | "TAG" | "IMAGE",
  value: string,
): string | null => {
  if (kind === "VERSION")
    return isVersion(value)
      ? null
      : `${JSON.stringify(value)} is not a version.`;
  if (kind === "TAG")
    return isTag(value) ? null : `${JSON.stringify(value)} is not a tag.`;
  return isImageTag(value)
    ? null
    : `${JSON.stringify(value)} is not the tag of an image.`;
};

/** Why these may not be the name and the address of a new environment, or null when they may. */
export function nameProblem(name: string, subdomain: string): string | null {
  if (!isEnvironmentName(name))
    return `The name ${JSON.stringify(name)} must be 2 to 31 characters: a lowercase letter, then lowercase letters, digits and dashes.`;
  if (!isSubdomain(subdomain))
    return `The subdomain ${JSON.stringify(subdomain)} must be one DNS label: lowercase letters, digits and dashes.`;
  if (isReservedSubdomain(subdomain))
    return `The subdomain ${subdomain} is reserved for the platform.`;
  return null;
}

const ONLY_A_PREVIEW =
  "Only a preview follows an image; its pull request's workflow opens it.";

export const environmentLifecycle = environmentModel.module("lifecycle", {
  operations: ({ global }) => ({
    create: global({
      input: ph.input({
        fields: {
          name: ph.String({ required: true }),
          subdomain: ph.String({ required: true }),
          owner: ph.String({ required: true }),
          package: ph.String({ required: true }),
          host: ph.String({ required: true }),
          followKind: ph.ref(FollowKind, { required: true }),
          followValue: ph.String({ required: true }),
          size: ph.ref(Size, { required: true }),
          dedicatedDatabase: ph.Boolean({ required: true }),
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
        const named =
          nameProblem(input.name, input.subdomain) ??
          previewNameProblem(input.name, input.subdomain);
        if (named !== null) throw new errors.InvalidInput(named);
        if (input.followKind === "IMAGE")
          throw new errors.InvalidInput(ONLY_A_PREVIEW);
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
        const problem = followProblem(input.followKind, input.followValue);
        if (problem !== null) throw new errors.InvalidInput(problem);

        state.name = input.name;
        state.subdomain = input.subdomain;
        state.owner = owner;
        state.app = { package: input.package, host: input.host };
        state.follow = { kind: input.followKind, value: input.followValue };
        state.size = input.size;
        state.access = "PRIVATE";
        state.dedicatedDatabase = input.dedicatedDatabase;
        state.sync = { pending: true, error: null, since: input.at };
      },
    }),

    setFollow: global({
      input: ph.input({
        fields: {
          kind: ph.ref(FollowKind, { required: true }),
          value: ph.String({ required: true }),
        },
      }),
      errors: { InvalidInput: { code: "INVALID_INPUT" } },
      reduce(state, input, { errors }) {
        if (state.preview != null)
          throw new errors.InvalidInput(
            "A preview runs its pull request's image, and moves with each push to it.",
          );
        if (input.kind === "IMAGE")
          throw new errors.InvalidInput(ONLY_A_PREVIEW);
        const problem = followProblem(input.kind, input.value);
        if (problem !== null) throw new errors.InvalidInput(problem);
        state.follow = { kind: input.kind, value: input.value };
        // Choosing what to run is also saying: try again.
        state.rollout.followPaused = false;
      },
    }),

    setSize: global({
      input: ph.input({ fields: { size: ph.ref(Size, { required: true }) } }),
      reduce(state, input) {
        state.size = input.size;
      },
    }),

    setAccess: global({
      input: ph.input({
        fields: { access: ph.ref(Access, { required: true }) },
      }),
      reduce(state, input) {
        state.access = input.access;
      },
    }),

    setStopped: global({
      input: ph.input({ fields: { stopped: ph.Boolean({ required: true }) } }),
      reduce(state, input) {
        state.stopped = input.stopped;
      },
    }),

    markRemoving: global({
      input: ph.input({ fields: {} }),
      reduce(state) {
        state.removing = true;
      },
    }),
  }),
});
