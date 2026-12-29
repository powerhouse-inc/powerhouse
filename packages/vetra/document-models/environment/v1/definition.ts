/**
 * Version 1 of the Environment document: one running copy of an app. It holds
 * what people decided (what to run, how big, who gets in, which settings) and
 * what Labs recorded while acting on it (the rollout, and whether the git
 * repository has caught up). It never holds the value of a secret.
 */
import { defineDocumentModel, ph } from "document-model";

export const FollowKind = ph.enum("FollowKind", {
  description:
    "VERSION: run exactly this version. TAG: run whatever version the tag names, and follow it when it moves. IMAGE: run the image of this tag, which no version names; only a preview follows an image.",
  values: ["VERSION", "TAG", "IMAGE"],
});
export const Size = ph.enum("Size", { values: ["SMALL", "MEDIUM", "LARGE"] });
export const Access = ph.enum("Access", {
  description:
    "PRIVATE: the owner only. PROTECTED: the owner and the people invited. PUBLIC: every member of the install.",
  values: ["PRIVATE", "PROTECTED", "PUBLIC"],
});
export const Phase = ph.enum("Phase", {
  description:
    "IDLE: nothing under way. DUMPING: the database is dumped before a new version. APPLYING: the target is rolled out. REVERTING: going back to what ran.",
  values: ["IDLE", "DUMPING", "APPLYING", "REVERTING"],
});

export const App = ph.object("App", {
  fields: {
    package: ph.String({ required: true }),
    host: ph.String({
      required: true,
      description: "Which host of the package runs.",
    }),
  },
});
export const Follow = ph.object("Follow", {
  fields: {
    kind: ph.ref(FollowKind, { required: true }),
    value: ph.String({ required: true }),
  },
});
export const Person = ph.object("Person", {
  fields: {
    address: ph.String({ required: true }),
    admin: ph.Boolean({
      required: true,
      description: "May manage this environment.",
    }),
    invitedBy: ph.String({ required: true }),
    invitedAt: ph.DateTime({ required: true }),
  },
});
export const Waiting = ph.object("Waiting", {
  description: "Someone who signed in at the environment and was refused.",
  fields: {
    address: ph.String({ required: true }),
    at: ph.DateTime({ required: true }),
  },
});
export const Setting = ph.object("Setting", {
  fields: {
    name: ph.String({ required: true }),
    value: ph.String({ required: true }),
  },
});
export const SecretFile = ph.object("SecretFile", {
  fields: {
    key: ph.String({ required: true }),
    mountPath: ph.String({ required: true }),
  },
});
export const Release = ph.object("Release", {
  fields: {
    version: ph.String({ required: true }),
    image: ph.String({ required: true }),
  },
});
export const Failure = ph.object("Failure", {
  fields: {
    version: ph.String({ required: true }),
    message: ph.String({ required: true }),
    at: ph.DateTime({ required: true }),
  },
});
export const Preview = ph.object("Preview", {
  description:
    "The pull request a preview environment runs. Its workflow opens, moves and closes it.",
  fields: {
    repository: ph.String({
      required: true,
      description: "owner/name, as connected.",
    }),
    pullRequest: ph.Int({ required: true }),
    branch: ph.String({ required: true }),
    commit: ph.String({
      required: true,
      description: "The commit its image was built from.",
    }),
    pushedAt: ph.DateTime({
      required: true,
      description:
        "When the workflow last told Labs of a push. Seven days without one, and Labs removes the preview.",
    }),
  },
});
export const Rollout = ph.object("Rollout", {
  fields: {
    phase: ph.ref(Phase, { required: true }),
    phaseSince: ph.DateTime(),
    running: ph.ref(Release, {
      description: "What ran when the last rollout ended.",
    }),
    target: ph.ref(Release, {
      description: "What is being rolled out, or gone back to.",
    }),
    failed: ph.ref(Failure, {
      description: "The last rollout that failed, until one succeeds.",
    }),
    followPaused: ph.Boolean({
      required: true,
      description:
        "A failure stops a followed tag from being tried again until someone says so.",
    }),
    waitingFor: ph.String({
      description: "Why the wanted version is not being rolled out yet.",
    }),
  },
});
export const Sync = ph.object("Sync", {
  description:
    "Whether the install's git repository holds this environment as the document describes it.",
  fields: {
    pending: ph.Boolean({ required: true }),
    error: ph.String(),
    since: ph.DateTime(),
  },
});

export const environmentModel = defineDocumentModel({
  id: "vetra-labs/environment",
  name: "Environment",
  description:
    "One environment of a Vetra Labs install: an app, the version it runs, who may enter and its settings.",
  extension: ".environment",
  version: 1,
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
            description: "Empty until `create`. Never changes after.",
          }),
          subdomain: ph.String({ required: true }),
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
      },
    },
  },
});

export const MAX_PEOPLE = 200;
export const MAX_WAITING = 50;
export const MAX_SETTINGS = 100;
export const MAX_SECRETS = 100;
export const MAX_FILES = 20;
export const MAX_VALUE_LENGTH = 4096;
export const MAX_TEXT_LENGTH = 500;
