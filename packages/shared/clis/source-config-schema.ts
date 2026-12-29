// JSON Schema (draft-07) for the source `powerhouse.config.json` (the file at
// the project root, hand-edited by developers, consumed by the `ph` CLI).
//
// Mirrors the `PowerhouseConfig` TypeScript type in ./types.ts. Drift between
// the TS type and this schema is guarded by ./source-config-schema.test.ts.
//
// Shared field shapes (PowerhousePackage, and the `connect` block emitted from
// the zod connectConfigSchema) are imported from `../connect/` so the source
// schema and the runtime schema (in builder-tools/connect-utils) stay in sync
// by construction.

import {
  phConnectRuntimeConfigSchema,
  powerhousePackageSchema,
} from "../connect/schema-fragments.js";
import { DEFAULT_RENOWN_URL, LOG_LEVELS } from "./constants.js";

const keyframeRuleSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    interval: {
      type: "integer",
      minimum: 1,
      description: "Write a keyframe every N revisions.",
    },
    keep: {
      type: ["integer", "null"],
      minimum: 1,
      description:
        "Keyframes kept per document stream, newest first; null keeps them all.",
    },
  },
} as const;

export const SOURCE_CONFIG_SCHEMA_ID =
  "https://powerhouse.inc/schemas/powerhouse.source.json";

export const sourceConfigSchema = {
  $schema: "http://json-schema.org/draft-07/schema#",
  $id: SOURCE_CONFIG_SCHEMA_ID,
  title: "Powerhouse source configuration",
  description:
    "Project-root powerhouse.config.json: the developer-edited build manifest read by the `ph` CLI and Vite plugins.",
  type: "object",
  additionalProperties: false,
  // No fields are strictly required at the file level: the `ph` CLI merges
  // DEFAULT_CONFIG (constants.ts) into whatever the file contains, so an
  // empty `{}` is a valid source config. The schema describes what fields
  // are *recognised* and their shapes, not what must be present.
  properties: {
    $schema: {
      type: "string",
      description:
        "Optional JSON Schema reference for editor autocomplete. Set to the GitHub-hosted schema URL.",
    },
    logLevel: {
      type: "string",
      enum: [...LOG_LEVELS],
      description: "Log level for CLI commands and the reactor.",
    },
    documentModelsDir: {
      type: "string",
      description: "Path to the project's document model definitions.",
    },
    editorsDir: {
      type: "string",
      description: "Path to the project's editors.",
    },
    processorsDir: {
      type: "string",
      description: "Path to the project's processors.",
    },
    subgraphsDir: {
      type: "string",
      description: "Path to the project's subgraphs.",
    },
    importScriptsDir: {
      type: "string",
      description: "Path to the project's import scripts.",
    },
    skipFormat: {
      type: "boolean",
      description:
        "When true, codegen skips Prettier formatting on generated files.",
    },
    interactive: {
      type: "boolean",
      description: "Run CLI commands in interactive mode where applicable.",
    },
    watch: {
      type: "boolean",
      description: "Watch source files and rerun on changes.",
    },
    reactor: {
      type: "object",
      additionalProperties: false,
      description: "Reactor server configuration.",
      properties: {
        port: {
          type: "number",
          description: "Port the reactor HTTP server listens on.",
        },
        keyframes: {
          type: "object",
          additionalProperties: false,
          description:
            "How many keyframes a document stream keeps and how often one is written. Without this block: a keyframe every 10 revisions, all kept. `PH_KEYFRAMES` overrides it.",
          properties: {
            default: {
              ...keyframeRuleSchema,
              description: "The rule for every type `types` does not name.",
            },
            types: {
              type: "object",
              description: "Rules by exact document type, over `default`.",
              additionalProperties: keyframeRuleSchema,
            },
          },
        },
      },
    },
    auth: {
      type: "object",
      additionalProperties: false,
      required: ["admins"],
      description: "Authentication and authorisation settings.",
      properties: {
        enabled: {
          type: "boolean",
          description: "Master toggle for the auth subsystem.",
        },
        admins: {
          type: "array",
          items: { type: "string" },
          description: "DIDs granted admin role.",
        },
        renown: {
          type: "object",
          additionalProperties: false,
          description:
            "Which Renown instance this reactor authenticates against, server-side.",
          properties: {
            source: {
              type: "string",
              enum: ["remote", "self"],
              description:
                'Source of truth for credential checks. "self" reads this reactor\'s own renown read model; "remote" (default) queries a Renown or Switchboard instance. Overridden by RENOWN_SOURCE.',
            },
            url: {
              type: "string",
              description: `Renown base URL, also used by this reactor's own identity. Defaults to ${DEFAULT_RENOWN_URL} (DEFAULT_RENOWN_URL). Overridden by RENOWN_URL.`,
            },
            switchboardUrl: {
              type: "string",
              description:
                "Switchboard GraphQL endpoint to read credentials from directly, skipping Renown discovery. Overridden by SWITCHBOARD_URL.",
            },
          },
        },
      },
    },
    switchboard: {
      type: "object",
      additionalProperties: false,
      description: "Switchboard server configuration.",
      properties: {
        port: {
          type: "number",
          description: "Port the switchboard HTTP server listens on.",
        },
      },
    },
    studio: {
      type: "object",
      additionalProperties: false,
      description: "Connect Studio dev-server configuration.",
      properties: {
        port: {
          type: "number",
          description: "Port the studio dev server listens on.",
        },
      },
    },
    packages: {
      type: "array",
      description:
        "Powerhouse packages this project depends on. Shape is shared with the runtime config.",
      items: powerhousePackageSchema,
    },
    vetra: {
      type: "object",
      additionalProperties: false,
      description:
        "Settings of a project's hosts/vetra, and the remote drive `ph init --remote-drive` records. A project without that host needs none of them.",
      properties: {
        driveUrl: {
          type: "string",
          description:
            "A remote drive the project was created from. Written by `ph init --remote-drive`; overridden by --remote-drive.",
        },
        connectPort: {
          type: "integer",
          description:
            "Port the Connect dev server of hosts/vetra listens on. Overridden by PH_VETRA_CONNECT_PORT or --connect-port.",
        },
        previewDrive: {
          type: "object",
          additionalProperties: false,
          description:
            "The Vetra Preview drive hosts/vetra creates in watch mode.",
          properties: {
            app: {
              type: "string",
              description:
                "Id of the drive app the preview drive opens in, e.g. a drive editor's `config.id`. `ph dev` sets it on the drive each time it starts; leaving it out keeps the drive's current app.",
            },
          },
        },
      },
    },
    assistant: {
      type: "object",
      additionalProperties: false,
      description:
        "The project's agent host (hosts/assistant): a headless Mastra agent API on the project switchboard.",
      properties: {
        port: {
          type: "integer",
          description:
            "Port the assistant host's chat-completions API listens on. Read by hosts/assistant/host.js (default 4910).",
        },
      },
    },
    workflows: {
      type: "object",
      additionalProperties: false,
      description: "Powerhouse workflows on this reactor.",
      properties: {
        enabled: {
          type: "boolean",
          description:
            "Register the workflow document models and run workflows, on the reactor and in Connect. PH_WORKFLOWS_ENABLED overrides it for the reactor, and connect.app.workflowsEnabled for Connect.",
        },
      },
    },
    agentsMd: {
      type: "object",
      additionalProperties: false,
      description: "The Powerhouse block of the project's AGENTS.md.",
      properties: {
        autoUpdate: {
          type: "boolean",
          description:
            "`ph dev` and `ph run dev` rewrite the block when it differs from the one the installed ph-cli writes. Set false to leave it to `ph migrate`. Defaults to true.",
        },
      },
    },
    app: {
      type: "object",
      additionalProperties: false,
      description:
        "The app's identity, minted once by `ph init` (`ph identity app` for an existing project).",
      properties: {
        did: {
          type: "string",
          pattern: "^did:key:z",
          description:
            "The did:key of the app's founding key. The private half is in .ph/app.key.json, which is not committed.",
        },
      },
    },
    packageRegistryUrl: {
      type: "string",
      description:
        "Project-wide package registry endpoint. Used by `ph install` / `ph publish` / `ph registry-login` and Switchboard, and copied verbatim into the runtime config so the Connect SPA's Package Manager UI reads the same registry.",
    },
    connect: {
      ...phConnectRuntimeConfigSchema,
      description:
        "Connect-specific UI customisations. Copied verbatim into the runtime config at build time.",
    },
  },
} as const;
