import { boolean, flag, option, optional, string } from "cmd-ts";
import { DEFAULT_RENOWN_URL } from "../constants.js";
import { debugArgs } from "./common.js";

const renownUrl = option({
  type: optional(string),
  long: "renown-url",
  description: `The Renown whose login to show or remove. Default: the project's (auth.renown.url), else PH_CONNECT_RENOWN_URL, else the only login (${DEFAULT_RENOWN_URL} among several).`,
});

// `ph whoami`.
export const whoamiArgs = {
  json: flag({
    type: optional(boolean),
    long: "json",
    description: "Print the identity as JSON",
  }),
  check: flag({
    type: optional(boolean),
    long: "check",
    description: "Ask Renown whether the login is still valid (network)",
  }),
  renownUrl,
  ...debugArgs,
};

// `ph logout`.
export const logoutArgs = {
  renownUrl,
  all: flag({
    type: optional(boolean),
    long: "all",
    description: "Log out at every Renown",
  }),
  force: flag({
    type: optional(boolean),
    long: "force",
    description:
      "Delete a login that records no Renown although no Renown this computer knows holds it (a credential left at its Renown is withdrawn with your wallet, on its /me page)",
  }),
  ...debugArgs,
};

// `ph identity new`.
export const identityNewArgs = {
  label: option({
    type: optional(string),
    long: "label",
    description:
      "What the identity is for (the service's name): printed with it and kept in the saved file",
  }),
  save: option({
    type: optional(string),
    long: "save",
    description:
      "Write the key to this file, readable by you only, instead of printing it; an existing file is never overwritten",
  }),
  json: flag({
    type: optional(boolean),
    long: "json",
    description: "Print the identity as JSON",
  }),
  ...debugArgs,
};

// `ph identity password`.
export const identityPasswordArgs = {
  remove: flag({
    type: optional(boolean),
    long: "remove",
    description:
      "Remove the password: the key is kept readable by your user only",
  }),
  ...debugArgs,
};

// `ph identity app`.
export const identityAppArgs = {
  json: flag({
    type: optional(boolean),
    long: "json",
    description: "Print the app's identity as JSON",
  }),
  ...debugArgs,
};
