import { option, optional, string } from "cmd-ts";

export const against = option({
  type: optional(string),
  long: "against",
  description:
    "Compare indexes with the last approved index-manifest.json or a verified first-release absence record",
});

export const indexComparisonArgs = {
  against,
  indexProfile: option({
    type: optional(string),
    long: "index-profile",
    description:
      "Check required routes, audiences, capabilities and limits against a data-only deployment profile",
  }),
};
