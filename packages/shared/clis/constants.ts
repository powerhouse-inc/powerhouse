import { homedir } from "node:os";
import { join } from "node:path";
import type { Manifest } from "../document-model/types.js";
import type { PowerhouseConfig } from "./types.js";

export const SECONDS_IN_DAY = 24 * 60 * 60;
export const DEFAULT_EXPIRY_DAYS = 7;
export const DEFAULT_EXPIRY_SECONDS = DEFAULT_EXPIRY_DAYS * SECONDS_IN_DAY;

export const DRIVES_PRESERVE_STRATEGIES = [
  "preserve-all",
  "preserve-by-url-and-detach",
] as const;

export const LOG_LEVELS = [
  "debug",
  "info",
  "warn",
  "error",
  "verbose",
] as const;

export const DEFAULT_TIMEOUT = 300 as const;

/**
 * Who operates an instance besides its `ADMINS`, as its launcher says:
 * {@link OS_USER_OPERATOR}, Ethereum addresses, or both, comma separated.
 */
export const OPERATOR_ENV = "PH_OPERATOR";

/** `PH_OPERATOR=os-user`: the identities of the OS user running the instance. */
export const OS_USER_OPERATOR = "os-user";

export const DEFAULT_CONNECT_STUDIO_PORT = 3000 as const;

export const DEFAULT_VETRA_CONNECT_PORT = 3001 as const;

export const DEFAULT_CONNECT_PREVIEW_PORT = 4173 as const;

export const DEFAULT_CONNECT_OUTDIR = ".ph/connect-build/dist/" as const;

// Defined in ../constants.ts, which browser code imports without node builtins.
export { DEFAULT_RENOWN_URL, LEGACY_RENOWN_URL } from "../constants.js";

export const DEFAULT_REGISTRY_URL = "https://registry.vetra.io" as const;

export const DEFAULT_SWITCHBOARD_PORT = 4001 as const;

// Per-project dev-server port bands. `ph init` assigns each project a port
// triple derived from its name, so two projects never collide and an agent's
// MCP URL can be baked into .mcp.json before a session starts.
//
// Two hard constraints picked these bands, both below 10000:
//
//   1. Below the OS ephemeral range. Linux allocates outbound source ports
//      from 32768-60999 (`/proc/sys/net/ipv4/ip_local_port_range`); macOS and
//      Windows start at 49152. A listener parked in that window can lose a
//      race to a transient outbound socket, which would surface as a
//      `--strictPort` failure blaming a project conflict that does not exist.
//   2. Below 10000, which is where ph-clint starts. ph-clint derives its own
//      per-CLI ports by hashing into 10000-59900, so staying under 10000
//      keeps the two schemes from ever contending.
//
// Within those limits the blocks were chosen by measuring which ports the
// Powerhouse repos actually reference: 2000-2999 has none, 7000-7999 has one,
// 6000-6999 has five. See PROJECT_PORT_DENYLIST in project-ports.ts for the
// individual ports skipped inside them.
export const PROJECT_PORT_BAND_SIZE = 1000 as const;
export const PROJECT_PORT_BAND_SWITCHBOARD = 7000 as const;
export const PROJECT_PORT_BAND_STUDIO = 6000 as const;
export const PROJECT_PORT_BAND_VETRA_CONNECT = 2000 as const;

/**
 * Icon for the drives switchboard creates by default, inlined as a data URI.
 *
 * A remote URL is the wrong shape for this: the value is baked into the drive
 * document and rendered by every Connect that opens it, so the icon only
 * appears when that client can reach that host. A desktop or air-gapped install
 * cannot, and the ipfs.io gateway this previously pointed at now answers 403
 * regardless.
 *
 * The mark is drawn dark-on-light so it stays legible against either theme.
 */
export const DEFAULT_DRIVE_ICON =
  "data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%2016%2016'%3E%3Crect%20width='16'%20height='16'%20rx='3'%20fill='%23F3F5F7'/%3E%3Cpath%20fill='%23343839'%20fill-rule='evenodd'%20clip-rule='evenodd'%20d='M10.0059%200L3.41636%205.45646C2.44979%206.25682%202.3795%207.71452%203.26456%208.60418L5.54425%2010.8957C6.21311%2011.568%206.35783%2012.6012%205.89944%2013.4314L4.48126%2016H2.13333C0.955126%2016%200%2015.0449%200%2013.8667V2.13333C0%200.955126%200.955126%200%202.13333%200H10.0059ZM11.2436%200L10.0128%202.24221C9.55899%203.06891%209.70183%204.09549%2010.3641%204.7669L12.7825%207.21868C13.6656%208.11402%2013.5866%209.57512%2012.612%2010.37L5.70922%2016H13.8667C15.0449%2016%2016%2015.0449%2016%2013.8667V2.13333C16%200.955126%2015.0449%200%2013.8667%200H11.2436Z'/%3E%3C/svg%3E" as const;

export const MINIMUM_NODE_VERSION = "24.0.0" as const;
export const POWERHOUSE_CONFIG_FILE = "powerhouse.config.json" as const;
export const PH_GLOBAL_DIR_NAME = ".ph" as const;

export const HOME_DIR = homedir();

export const POWERHOUSE_GLOBAL_DIR = join(HOME_DIR, PH_GLOBAL_DIR_NAME);

// Workspace packages that go in peerDependencies of every generated project.
export const VERSIONED_PEER_DEPENDENCIES = [
  "document-model",
  "@powerhousedao/reactor-browser",
  // Offered routes import it; the Connect that loads the package provides it.
  "@powerhousedao/connect-core",
];

type PeerSpec = { peer: string; dev: string };

export const REACTOR_API_PACKAGE = "@powerhousedao/reactor-api";
export const ANALYTICS_ENGINE_CORE_PACKAGE =
  "@powerhousedao/analytics-engine-core";
export const GRAPHQL_PACKAGE = "graphql";
export const GRAPHQL_TAG_PACKAGE = "graphql-tag";
export const PIECES_FRAMEWORK_PACKAGE = "@powerhousedao/pieces-framework";
export const CLINT_PACKAGE = "@powerhousedao/clint";
// The agent framework a generated agent (`ph generate agent`) imports; the
// host's clint drives it, so a project names them as peers.
export const MASTRA_CORE_PACKAGE = "@mastra/core";
export const MASTRA_MEMORY_PACKAGE = "@mastra/memory";
export const MASTRA_LIBSQL_PACKAGE = "@mastra/libsql";
export const MASTRA_MCP_PACKAGE = "@mastra/mcp";
export const KYSELY_PACKAGE = "kysely";
export const RELATIONAL_DB_PROCESSOR_CLASS = "RelationalDbProcessor";

// The module a package's ./cli export is built from: its `defineCli` result.
// Node-only like ./pieces: a Cli runs in a terminal, never in Connect. It is
// its own build (buildCliBuildConfig), not an entry of the node build. Here,
// not in build-config, so codegen detects a Cli by the file the build reads.
export const CLI_ENTRY = "cli/index.ts";

// Where a project's agents live and how an agent factory is named: `ph
// generate agent` writes `agents/<kebab>.agent.ts`, and codegen detects the
// agent feature by that suffix (the assembly file agents/agent.ts is not one).
export const AGENTS_DIR = "agents";
export const AGENT_FACTORY_SUFFIX = ".agent.ts";

// External peerDependencies of every generated project.
// `peer` is the consumer-facing range; `dev` is the exact build-tested pin.
// graphql / graphql-tag are always-on because the workspace packages pulled
// in by every `ph init` project (codegen, reactor-api, reactor-browser,
// vetra-packages) declare them as peers — even projects without subgraphs
// need them in scope so pnpm hoists a single graphql instance.
export const PEER_EXTERNAL_DEPENDENCIES = {
  [GRAPHQL_PACKAGE]: { peer: "^16", dev: "16.12.0" },
  [GRAPHQL_TAG_PACKAGE]: { peer: "^2", dev: "2.12.6" },
  react: { peer: "^19", dev: "19.2.6" },
  "react-dom": { peer: "^19", dev: "19.2.6" },
  zod: { peer: "^4", dev: "4.6.5" },
  // Project routes import it; Connect and connect-core take the project's copy.
  "@tanstack/react-router": { peer: "^1.170.41", dev: "1.170.41" },
} as const satisfies Record<string, PeerSpec>;

// Per-feature deps added dynamically by codegen when required. `devVersioned`
// is for a workspace package the build inlines, which no consumer provides.
export const FEATURE_DEPENDENCIES = {
  analyticsProcessor: {
    peerVersioned: [ANALYTICS_ENGINE_CORE_PACKAGE],
    peerExternal: {},
    devVersioned: [],
  },
  // The schema `ph generate migration-file` writes imports kysely's types, and
  // queries import its `sql`; the host's kysely runs them.
  relationalDbProcessor: {
    peerVersioned: [],
    peerExternal: { [KYSELY_PACKAGE]: { peer: "^0.28", dev: "0.28.16" } },
    devVersioned: [],
  },
  // A subgraph's BaseSubgraph is the host's: the build leaves it external.
  subgraph: {
    peerVersioned: [REACTOR_API_PACKAGE],
    peerExternal: {},
    devVersioned: [],
  },
  // Each piece is bundled whole (build-pieces.mts), framework included, so the
  // framework is only ever needed to compile the piece's own source.
  piece: {
    peerVersioned: [],
    peerExternal: {},
    devVersioned: [PIECES_FRAMEWORK_PACKAGE],
  },
  // A Cli runs on the host's clint: the build leaves every clint import
  // external (CLINT_EXTERNAL), so the package must name it for its consumers.
  cli: {
    peerVersioned: [CLINT_PACKAGE],
    peerExternal: {},
    devVersioned: [],
  },
  // An agent factory (agents/<name>.agent.ts) imports the Mastra framework
  // that the host's clint drives: the Cli build leaves the declared packages
  // external, so the project names them. `dev` mirrors the catalog pins
  // (pnpm-workspace.yaml); `peer` is the matching caret range.
  agent: {
    peerVersioned: [],
    peerExternal: {
      [MASTRA_CORE_PACKAGE]: { peer: "^1.67.0", dev: "1.67.0" },
      [MASTRA_MEMORY_PACKAGE]: { peer: "^1.30.0", dev: "1.30.0" },
      [MASTRA_LIBSQL_PACKAGE]: { peer: "^1.23.0", dev: "1.23.0" },
      [MASTRA_MCP_PACKAGE]: { peer: "^2.3.0", dev: "2.3.0" },
    },
    devVersioned: [],
  },
} as const satisfies Record<
  string,
  {
    peerVersioned: readonly string[];
    peerExternal: Record<string, PeerSpec>;
    devVersioned: readonly string[];
  }
>;

export const VERSIONED_DEPENDENCIES = [
  ...VERSIONED_PEER_DEPENDENCIES,
  ...FEATURE_DEPENDENCIES.analyticsProcessor.peerVersioned,
  ...FEATURE_DEPENDENCIES.subgraph.peerVersioned,
  ...FEATURE_DEPENDENCIES.cli.peerVersioned,
];

// Transitive dependencies whose postinstall scripts the generated project
// trusts. Mirrors the `allowBuilds` map in the boilerplate's
// pnpm-workspace.yaml and is also passed as `--allow-build` flags to
// `pnpm dlx @powerhousedao/ph-cli init` so pnpm 11's strict-dep-builds
// default doesn't prompt during the outer dlx download.
export const BOILERPLATE_ALLOWED_BUILDS = [
  "@apollo/protobufjs",
  "@datadog/pprof",
  "@parcel/watcher",
  "@reown/appkit",
  "bufferutil",
  "esbuild",
  "keccak",
  "protobufjs",
  "utf-8-validate",
] as const;

// Single-version pins the boilerplate enforces on generated projects,
// avoiding duplicates from coexisting version ranges. Rendered as pnpm
// `overrides` (pnpm-workspace.yaml) and as package.json `resolutions` and
// `overrides`, with each pin also an exact devDependency. Generated-project
// only — never change the monorepo catalog for this (a re-resolution there
// pulls a tsc-crashing TS6 beta).
export const BOILERPLATE_DEPENDENCY_OVERRIDES = {
  "date-fns": "4.3.0",
  vite: "8.3.8",
  rolldown: "1.2.19",
} as const satisfies Record<string, string>;

// Pins on packages a generated project only gets through its dependencies,
// rendered like the ones above but never as devDependencies, so the npm
// `overrides` entry is the literal version. npm checks a direct dependency's
// peers against the project: @solana/kit's optional `typescript ^5` peer
// against the project's TypeScript 7 fails `ph init` with ERESOLVE.
//
// They hold @privy-io/react-auth's optional peers to the kit that installs:
// its open ranges (`@solana-program/system >=0.8.0`) let a fresh install take
// system 0.16 and token 0.16+, which import `@solana/kit/program-client-core`
// (kit ^8), while the kit that installs is 5.5.1, and `ph connect build`
// fails. These are the monorepo lockfile's versions.
export const BOILERPLATE_TRANSITIVE_OVERRIDES = {
  "@solana/kit": "5.5.1",
  "@solana-program/system": "0.10.0",
  "@solana-program/token": "0.9.0",
} as const satisfies Record<string, string>;

export const VERSIONED_DEV_DEPENDENCIES = [
  "@powerhousedao/ph-cli",
  "@powerhousedao/reactor",
  "@powerhousedao/shared",
  "@powerhousedao/connect",
  "@powerhousedao/design-system",
  // uniform-runners: the runner modules the scaffolded hosts/*/host.js
  // files name (desktop runner, mastra-runner/cli-runner, and the generic
  // compound they build on); dormant in classic projects until the feature
  // flag defaults on.
  "@powerhousedao/host-core",
  "@powerhousedao/clint",
  "@powerhousedao/desktop",
  // the switchboard plugins the scaffolded switchboard host composes
  // (workflows, mcp, …) and their PHPluginConfigs types for tsc -p hosts.
  "@powerhousedao/switchboard",
];

// The host `ph dev` runs, and the one earlier scaffolds wrote in its place:
// a project that has only the earlier one keeps running it.
export const DEV_HOST = "dev" as const;
export const LEGACY_DEV_HOST = "vetra" as const;

// The plugins a project's hosts/vetra composes. `ph migrate` manages them
// only in a project that has that host; no scaffold installs them.
export const LEGACY_DEV_HOST_DEV_DEPENDENCIES = ["@powerhousedao/vetra-studio"];

export const packageJsonExports = {
  ".": {
    types: "./dist/types/index.d.ts",
    browser: "./dist/browser/index.js",
    node: "./dist/node/index.mjs",
  },
  "./reactor": {
    types: "./dist/types/reactor/index.d.ts",
    browser: "./dist/browser/reactor/index.js",
  },
  "./document-models": {
    types: "./dist/types/document-models/index.d.ts",
    browser: "./dist/browser/document-models/index.js",
    node: "./dist/node/document-models/index.mjs",
  },
  "./document-models/*": {
    types: "./dist/types/document-models/*/index.d.ts",
    browser: "./dist/browser/document-models/*/index.js",
    node: "./dist/node/document-models/*/index.mjs",
  },
  "./editors": {
    types: "./dist/types/editors/index.d.ts",
    browser: "./dist/browser/editors/index.js",
    node: "./dist/node/editors/index.mjs",
  },
  "./editors/*": {
    types: "./dist/types/editors/*/editor.d.ts",
    browser: "./dist/browser/editors/*/editor.js",
    node: "./dist/node/editors/*/editor.mjs",
  },
  "./subgraphs": {
    types: "./dist/types/subgraphs/index.d.ts",
    node: "./dist/node/subgraphs/index.mjs",
  },
  "./scalars": {
    types: "./dist/types/scalars/index.d.ts",
    browser: "./dist/browser/scalars/index.js",
    node: "./dist/node/scalars/index.mjs",
  },
  // The routes the package offers other Connects; built when it has any.
  "./connect-routes": {
    browser: "./dist/browser/connect-routes.js",
  },
  "./processors": {
    types: "./dist/types/processors/index.d.ts",
    browser: "./dist/browser/processors/index.js",
    node: "./dist/node/processors/index.mjs",
  },
  // Node only, as the build is: a piece is loaded by a host process, never by
  // the browser. Without these a package can build a piece and still fail the
  // `packageName/pieces` import a host resolves it through.
  "./pieces": {
    types: "./dist/types/pieces/index.d.ts",
    node: "./dist/node/pieces/index.mjs",
  },
  "./pieces/*": {
    types: "./dist/types/pieces/*/index.d.ts",
    node: "./dist/node/pieces/*/index.mjs",
  },
  // Node only too: the package's `defineCli` result, which the Cli runner
  // (`@powerhousedao/clint/cli-runner`) or a product bin runs in a terminal.
  "./cli": {
    types: "./dist/types/cli/index.d.ts",
    node: "./dist/node/cli/index.mjs",
  },
  "./manifest": "./dist/powerhouse.manifest.json",
  "./style.css": "./dist/style.css",
} as const;

export const packageScripts = {
  "test:watch": "vitest",
  // Routes type-check against the tree, which a dev run or a build would write.
  lint: "ph-cli generate connect-routes && oxlint --type-aware --type-check",
  "lint:fix":
    "ph-cli generate connect-routes && oxlint --type-aware --type-check --fix",
  format: "oxfmt",
  "format:check": "oxfmt --check",
  tsc: "ph-cli generate connect-routes && tsc",
  "tsc:watch": "tsc --watch",
  generate: "ph-cli generate",
  // The project's hosts (hosts/<name>/host.js), as `ph run <host>`.
  connect: "ph-cli run connect",
  build: "ph-cli build",
  dev: "ph-cli run dev",
  // The MCP configs run it as `node --run mcp`, which needs no shell on Windows.
  mcp: "ph-cli mcp",
} as const;

// The scripts of `packageScripts` that run the host of the same name.
export const HOST_PACKAGE_SCRIPTS: readonly (keyof typeof packageScripts)[] = [
  "connect",
  "dev",
];

// The values earlier scaffolds wrote for a script of `packageScripts`. `ph
// migrate` updates a script that still holds one of these, and keeps any
// other value as the project's own.
export const SUPERSEDED_PACKAGE_SCRIPTS: Partial<
  Record<keyof typeof packageScripts, readonly string[]>
> = {
  lint: [
    "eslint --config eslint.config.js --cache",
    "eslint --config eslint.config.js --cache --cache-strategy content",
    "oxlint --type-aware --type-check",
  ],
  "lint:fix": [
    "npm run lint -- --fix",
    "oxlint --type-aware --type-check --fix",
  ],
  tsc: ["tsc"],
  build: ["npm run tsc && npm run tailwind"],
  // The classic commands, before the hosts.
  connect: ["ph-cli connect"],
};

// Scripts earlier scaffolds wrote under names `packageScripts` no longer has.
// `ph migrate` handles one that still holds the scaffold's value: it sets
// `replacement` when the project has `host`, and removes a script that has no
// replacement, as the command or file it ran is gone. Any other value is the
// project's own and stays.
export const RETIRED_PACKAGE_SCRIPTS: Record<
  string,
  { values: readonly string[]; replacement?: string; host?: string }
> = {
  reactor: {
    values: ["ph-cli reactor"],
    replacement: "ph-cli run switchboard",
    host: "switchboard",
  },
  // The classic dev mode; `ph-cli vetra` opens Vetra Studio.
  vetra: {
    values: ["ph-cli vetra"],
    replacement: "ph-cli run vetra",
    host: LEGACY_DEV_HOST,
  },
  service: { values: ["ph-cli service"] },
  "service-startup": {
    values: [
      "bash ./node_modules/@powerhousedao/ph-cli/dist/scripts/service-startup.sh",
    ],
  },
  "service-unstartup": {
    values: [
      "bash ./node_modules/@powerhousedao/ph-cli/dist/scripts/service-unstartup.sh",
    ],
  },
};

export const externalDependencies = {} as const;

// eslint/prettier devDependencies present in projects scaffolded before the oxc migration.
// Stripped from package.json during `ph migrate`.
export const LEGACY_LINT_FORMAT_DEPENDENCIES = [
  "@eslint/js",
  "eslint",
  "eslint-config-prettier",
  "eslint-plugin-prettier",
  "eslint-plugin-react",
  "eslint-plugin-react-hooks",
  "globals",
  "prettier",
  "typescript-eslint",
] as const;

// Legacy lint/format config files written by eslint/prettier boilerplate.
// Removed from the project root during `ph migrate`.
export const LEGACY_LINT_FORMAT_FILES = [
  "eslint.config.js",
  "eslint.config.mjs",
  "eslint.config.cjs",
  "eslint.config.ts",
  ".eslintrc",
  ".eslintrc.js",
  ".eslintrc.cjs",
  ".eslintrc.json",
  ".eslintrc.yml",
  ".eslintrc.yaml",
  ".eslintignore",
  ".prettierrc",
  ".prettierrc.js",
  ".prettierrc.cjs",
  ".prettierrc.json",
  ".prettierrc.yml",
  ".prettierrc.yaml",
  "prettier.config.js",
  "prettier.config.cjs",
  "prettier.config.mjs",
  ".prettierignore",
] as const;

export const externalDevDependencies = {
  "@electric-sql/pglite": "0.3.15",
  "@electric-sql/pglite-tools": "0.2.20",
  "@powerhousedao/document-engineering": "1.40.5",
  "@tailwindcss/cli": "^4.1.18",
  "@tailwindcss/vite": "^4.1.18",
  "@types/node": "^24.9.2",
  "@types/react": "^19.2.3",
  "@types/react-dom": "^19.2.3",
  "@vitejs/plugin-react": "^6.0.1",
  "@vitest/coverage-v8": "5.0.3",
  oxfmt: "0.68.0",
  oxlint: "1.83.0",
  "oxlint-tsgolint": "7.0.2001",
  tailwindcss: "^4.1.16",
  typescript: "~7.0.2",
  vite: "^8.0.10",
  vitest: "5.0.3",
} as const;

export const defaultManifest: Manifest = {
  name: "",
  description: "",
  category: "",
  publisher: {
    name: "",
    url: "",
  },
  documentModels: [],
  editors: [],
  apps: [],
  subgraphs: [],
  processors: [],
};

const DEFAULT_DOCUMENT_MODELS_DIR = "./document-models";
const DEFAULT_EDITORS_DIR = "./editors";
const DEFAULT_PROCESSORS_DIR = "./processors";
const DEFAULT_SUBGRAPHS_DIR = "./subgraphs";
const DEFAULT_IMPORT_SCRIPTS_DIR = "./scripts";
const DEFAULT_SKIP_FORMAT = false;
const DEFAULT_LOG_LEVEL = "info";

export const DEFAULT_CONFIG: PowerhouseConfig = {
  documentModelsDir: DEFAULT_DOCUMENT_MODELS_DIR,
  editorsDir: DEFAULT_EDITORS_DIR,
  processorsDir: DEFAULT_PROCESSORS_DIR,
  subgraphsDir: DEFAULT_SUBGRAPHS_DIR,
  importScriptsDir: DEFAULT_IMPORT_SCRIPTS_DIR,
  skipFormat: DEFAULT_SKIP_FORMAT,
  logLevel: DEFAULT_LOG_LEVEL,
  auth: {
    enabled: false,
    admins: [],
  },
};
