import { boolean, flag, option, optional, string } from "cmd-ts";
import { debugArgs } from "./common.js";
import { DEFAULT_EXPIRY_DAYS } from "../constants.js";

export const accessTokenArgs = {
  expiry: option({
    long: "expiry",
    type: optional(string),
    description: `Token expiry duration. Supports: "7d" (days), "24h" (hours), "3600" or "3600s" (seconds)`,
    defaultValue: () => `${DEFAULT_EXPIRY_DAYS}d` as const,
    defaultValueIsSerializable: true,
  }),
  audience: option({
    long: "audience",
    type: optional(string),
    description:
      "The host the token is for (its aud): its URL or host[:port]. Required, unless --no-audience: a 6.4 host refuses a token that names another host, or none",
  }),
  noAudience: flag({
    type: boolean,
    long: "no-audience",
    description:
      "Mint a token that names no host, for a host older than 6.4: every 6.4 host and the package registry refuse it",
    defaultValue: () => false as const,
    defaultValueIsSerializable: true,
  }),
  ...debugArgs,
};
