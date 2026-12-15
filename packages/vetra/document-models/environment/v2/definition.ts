/**
 * Version 2 of the Environment document: one running copy of an app. It holds
 * what people decided (what to run, how big, who gets in, which settings),
 * what Labs recorded while acting on it (the rollout, and whether the git
 * repository has caught up), and what Labs said about each operation a
 * builder wrote (`verdicts`, and `admitted` once Labs accepts the
 * environment itself). It never holds the value of a secret.
 */
import { defineDocumentModel, ph } from "document-model";
import {
  Access,
  App,
  Follow,
  Person,
  Preview,
  Rollout,
  SecretFile,
  Setting,
  Size,
  Sync,
  Waiting,
} from "../v1/definition.js";

export {
  Access,
  App,
  Failure,
  Follow,
  FollowKind,
  MAX_FILES,
  MAX_PEOPLE,
  MAX_SECRETS,
  MAX_SETTINGS,
  MAX_TEXT_LENGTH,
  MAX_VALUE_LENGTH,
  MAX_WAITING,
  Person,
  Phase,
  Preview,
  Release,
  Rollout,
  SecretFile,
  Setting,
  Size,
  Sync,
  Waiting,
} from "../v1/definition.js";

export const Verdict = ph.object("Verdict", {
  description:
    "What Labs said about one operation a builder wrote. An operation without one is pending.",
  fields: {
    operationId: ph.String({
      required: true,
      description:
        "The id of the operation judged. Merging reorders operations, so a verdict names the operation, not its index.",
    }),
    accepted: ph.Boolean({ required: true }),
    reason: ph.String({
      description: "Why it was refused; null when accepted.",
    }),
    at: ph.DateTime({ required: true }),
  },
});

export const environmentModel = defineDocumentModel({
  id: "vetra-labs/environment",
  name: "Environment",
  description:
    "One environment of a Vetra Labs install: an app, the version it runs, who may enter and its settings.",
  extension: ".environment",
  version: 2,
  author: {
    name: "vetra-labs",
    website: null,
  },
  scopes: {
    global: {
      schema: ph.object("EnvironmentState", {
        fields: {
          name: ph.String({
            required: true,
            description:
              "Empty until `create`. `setAddress` changes it until Labs admits the environment; it never changes after.",
          }),
          subdomain: ph.String({
            required: true,
            description:
              "`setAddress` changes it until Labs admits the environment; it never changes after.",
          }),
          owner: ph.String({ required: true }),
          app: ph.ref(App, { required: true }),
          follow: ph.ref(Follow, { required: true }),
          size: ph.ref(Size, { required: true }),
          access: ph.ref(Access, { required: true }),
          people: ph.list(ph.ref(Person, { required: true }), {
            required: true,
          }),
          waiting: ph.list(ph.ref(Waiting, { required: true }), {
            required: true,
          }),
          dedicatedDatabase: ph.Boolean({ required: true }),
          settings: ph.list(ph.ref(Setting, { required: true }), {
            required: true,
          }),
          secrets: ph.list(ph.String({ required: true }), {
            required: true,
            description: "Names only. The values are in OpenBao.",
          }),
          files: ph.list(ph.ref(SecretFile, { required: true }), {
            required: true,
          }),
          settingsRevision: ph.String({ required: true }),
          stopped: ph.Boolean({ required: true }),
          removing: ph.Boolean({ required: true }),
          rollout: ph.ref(Rollout, { required: true }),
          sync: ph.ref(Sync, { required: true }),
          preview: ph.ref(Preview, {
            description:
              "Null for an environment people made; set for the preview of a pull request.",
          }),
          verdicts: ph.list(ph.ref(Verdict, { required: true }), {
            required: true,
            description: "One per operation Labs judged, keyed by its id.",
          }),
          admitted: ph.Boolean({
            required: true,
            description:
              "False until Labs accepts the environment itself, then true for good.",
          }),
        },
      }),
      initialValue: {
        name: "",
        subdomain: "",
        owner: "",
        app: { package: "", host: "" },
        follow: { kind: "TAG", value: "latest" },
        size: "SMALL",
        access: "PRIVATE",
        people: [],
        waiting: [],
        dedicatedDatabase: false,
        settings: [],
        secrets: [],
        files: [],
        settingsRevision: "",
        stopped: false,
        removing: false,
        rollout: {
          phase: "IDLE",
          phaseSince: null,
          running: null,
          target: null,
          failed: null,
          followPaused: false,
          waitingFor: null,
        },
        sync: { pending: false, error: null, since: null },
        preview: null,
        verdicts: [],
        admitted: false,
      },
    },
  },
});
