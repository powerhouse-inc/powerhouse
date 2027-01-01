import { defineIndex, from } from "document-model";

export const folderPairs = defineIndex({
  name: "folderPairs",
  execution: "materialized",
  access: { scope: "drive", require: "read", traversal: "descendants" },
  sources: {
    parent: from({ kind: "drive-folder", version: 1 }),
    match: from({ kind: "drive-folder", version: 1 }),
  },
  query: ({ db }) =>
    db
      .selectFrom("parent")
      .innerJoin("match", "parent.nodeId", "match.nodeId")
      .select("parent.nodeId"),
  key: ["nodeId"],
});
