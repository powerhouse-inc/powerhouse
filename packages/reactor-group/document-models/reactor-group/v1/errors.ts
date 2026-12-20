/**
 * The operation errors of version 1 of powerhouse/reactor-group.
 * Each operation lists the errors it throws.
 */
import { ph } from "document-model";

export const InvalidGroupName = ph.error("InvalidGroupName", {
  description:
    "The group name is empty after trimming or longer than 200 characters.",
});

export const InvalidGroupDescription = ph.error("InvalidGroupDescription", {
  description: "The group description is longer than 2000 characters.",
});

export const InvalidMemberAddress = ph.error("InvalidMemberAddress", {
  description: "The member address is empty after trimming.",
});

export const DuplicateMember = ph.error("DuplicateMember", {
  description:
    "The address is already a member of the group under case-insensitive comparison.",
});

export const GroupMemberLimitExceeded = ph.error("GroupMemberLimitExceeded", {
  description: "The group already holds the maximum number of members.",
});

export const MemberNotFound = ph.error("MemberNotFound", {
  description:
    "The address is not a member of the group under case-insensitive comparison.",
});
