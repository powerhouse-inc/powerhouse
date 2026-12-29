/**
 * Version 1 of the Reactor Group document model: its metadata, its state type
 * and its initial state.
 */
import { defineDocumentModel, ph } from "document-model";

const ReactorGroupState = ph.object("ReactorGroupState", {
  description:
    "A member address list gated by the group document's own auth scope. Addresses\nare stored as given and compared case-insensitively, matching how { address }\nprincipals are compared during auth evaluation.",
  fields: {
    name: ph.String({
      required: true,
      description: "Display name of the group.",
    }),
    description: ph.String({
      required: true,
      description: "Free-text description of the group's purpose.",
    }),
    members: ph.list(ph.String({ required: true }), {
      required: true,
      description:
        "Member wallet addresses. No duplicates under case-insensitive comparison.",
    }),
  },
});

export const reactorGroupModel = defineDocumentModel({
  id: "powerhouse/reactor-group",
  name: "Reactor Group",
  description:
    "A group of member addresses referenced by { group } principals in the auth scope. Group membership is folded at an operation's position during auth evaluation, so reducers are strict and deterministic: duplicate or unknown members are errors, and membership is capped.",
  extension: ".phrg",
  version: 1,
  author: { name: "Powerhouse", website: "https://powerhouse.inc" },
  scopes: {
    global: {
      schema: ReactorGroupState,
      initialValue: { name: "", description: "", members: [] },
    },
  },
});
