import { ph } from "document-model";
import { reactorGroupModel } from "../definition.js";
import {
  DuplicateMember,
  GroupMemberLimitExceeded,
  InvalidGroupDescription,
  InvalidGroupName,
  InvalidMemberAddress,
  MemberNotFound,
} from "../errors.js";

/** Every replica folds group state during auth evaluation, so membership is capped. */
export const MAX_GROUP_MEMBERS = 1000;

export const MAX_GROUP_NAME_LENGTH = 200;

export const MAX_GROUP_DESCRIPTION_LENGTH = 2000;

/**
 * The runtime reduces an operation into the scope it declares, whatever scope
 * its action names. Group state is global, so an action stored under another
 * scope is refused: it must never change the member list a replica reads.
 */
function refuseOtherScopes({ scope }: { readonly scope: string }): void {
  if (scope !== "global") {
    throw new Error(
      `Group operations apply to the global scope, not "${scope}"`,
    );
  }
}

/** Addresses are compared case-insensitively, matching { address } principals. */
function sameAddress(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

export const groupOperations = reactorGroupModel.module("group", {
  description: "Manage the group's identity and its member address list.",
  operations: ({ global }) => ({
    setGroupName: global({
      description:
        "Set the display name of the group. The name must be non-empty after trimming and at most 200 characters.",
      input: { name: ph.String({ required: true }) },
      errors: [InvalidGroupName],
      reduce(state, input, { action }) {
        refuseOtherScopes(action);
        const name = input.name.trim();
        if (name === "" || name.length > MAX_GROUP_NAME_LENGTH) {
          throw new InvalidGroupName(
            `Group name must be non-empty and at most ${MAX_GROUP_NAME_LENGTH} characters`,
          );
        }
        state.name = name;
      },
    }),
    setGroupDescription: global({
      description:
        "Set the free-text description of the group. The description is at most 2000 characters.",
      input: { description: ph.String({ required: true }) },
      errors: [InvalidGroupDescription],
      reduce(state, input, { action }) {
        refuseOtherScopes(action);
        const description = input.description;
        if (description.length > MAX_GROUP_DESCRIPTION_LENGTH) {
          throw new InvalidGroupDescription(
            `Group description must be at most ${MAX_GROUP_DESCRIPTION_LENGTH} characters`,
          );
        }
        state.description = description;
      },
    }),
    addMember: global({
      description:
        "Add a member address to the group. The address must be non-empty after trimming, must not already be a member under case-insensitive comparison, and the group must be below the member cap.",
      input: { address: ph.String({ required: true }) },
      errors: [InvalidMemberAddress, DuplicateMember, GroupMemberLimitExceeded],
      reduce(state, input, { action }) {
        refuseOtherScopes(action);
        const address = input.address.trim();
        if (address === "") {
          throw new InvalidMemberAddress("Member address must be non-empty");
        }
        if (state.members.some((member) => sameAddress(member, address))) {
          throw new DuplicateMember(`Address is already a member: ${address}`);
        }
        if (state.members.length >= MAX_GROUP_MEMBERS) {
          throw new GroupMemberLimitExceeded(
            `A group holds at most ${MAX_GROUP_MEMBERS} members`,
          );
        }
        state.members.push(address);
      },
    }),
    removeMember: global({
      description:
        "Remove a member address from the group, matched case-insensitively. Removing an address that is not a member is an error.",
      input: { address: ph.String({ required: true }) },
      errors: [MemberNotFound],
      reduce(state, input, { action }) {
        refuseOtherScopes(action);
        const address = input.address.trim();
        const index = state.members.findIndex((member) =>
          sameAddress(member, address),
        );
        if (index === -1) {
          throw new MemberNotFound(`Address is not a member: ${address}`);
        }
        state.members.splice(index, 1);
      },
    }),
  }),
});
