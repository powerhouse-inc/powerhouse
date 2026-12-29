import { deriveProjectPorts } from "@powerhousedao/shared/clis/project-ports";
import { DEFAULT_CONNECT_CONFIG } from "@powerhousedao/shared/connect";
import { DEFAULT_REGISTRY_URL } from "@powerhousedao/shared/registry";

const {
  instance: _instance,
  app: { cookieBanner: _cookieBanner, ...scaffoldedApp } = {},
  ...scaffoldedConnect
} = DEFAULT_CONNECT_CONFIG;
const { appName, icon, ...branding } = scaffoldedConnect.branding ?? {};
const SCAFFOLDED_CONNECT_CONFIG = {
  ...scaffoldedConnect,
  // A build input the runtime defaults leave out; listed so the key shows.
  branding: { appName, icon, favicon: null, ...branding },
  app: scaffoldedApp,
};

type BuildPowerhouseConfigTemplateArgs = {
  /** Project name, hashed to assign this project's dev-server ports. */
  name: string;
  tag?: string;
  version?: string;
  remoteDrive?: string;
  /** The Renown the project signs in at (`ph init --renown`). */
  renownUrl?: string;
  /** The package registry, when not the default (the install's, `ph init --renown`). */
  packageRegistryUrl?: string;
  /** The did:key of the project's founding key, minted by `ph init`. */
  appDid?: string;
};

/**
 * Names the app's identity in a project's config: top-level `app.did`, placed
 * after `packageRegistryUrl`. Any other `app` field stays; the DID is replaced.
 */
export function withAppDid(
  config: Record<string, unknown>,
  appDid: string,
): Record<string, unknown> {
  const app = { ...(config.app as object | undefined), did: appDid };
  if ("app" in config) return { ...config, app };
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config)) {
    if (key === "connect") out.app = app;
    out[key] = value;
  }
  if (!("app" in out)) out.app = app;
  return out;
}

/**
 * Ties a project's config to `renownUrl`: its switchboard checks credentials
 * there (`auth.renown.url`) and its Connect signs in there
 * (`connect.renown.url`). Authentication stays as it was: no `auth.enabled`.
 */
export function withProjectRenown(
  config: Record<string, unknown>,
  renownUrl: string,
): Record<string, unknown> {
  const auth = (config.auth ?? {}) as Record<string, unknown>;
  const connect = (config.connect ?? {}) as Record<string, unknown>;
  return {
    ...config,
    auth: {
      ...auth,
      admins: auth.admins ?? [],
      renown: { ...(auth.renown as object | undefined), url: renownUrl },
    },
    connect: {
      ...connect,
      renown: { ...(connect.renown as object | undefined), url: renownUrl },
    },
  };
}

/**
 * Render the `powerhouse.config.json` scaffolded into newly-created projects
 * by `ph init`.
 *
 * The `connect` block is populated from `DEFAULT_CONNECT_CONFIG` so every
 * runtime field is present in the scaffolded file. Dev consumers that read
 * the source config directly (notably `ph run dev`, which has no dist file)
 * see fully-defined values instead of `undefined`. `connect.instance` and
 * `connect.app.cookieBanner` are the exceptions: unset, the dev host picks
 * its own reactor client and turns the cookie banner off.
 */
// Kept `async` for callsite signature compatibility (callers already
// `await` the result). The body is synchronous.
// eslint-disable-next-line @typescript-eslint/require-await
export async function buildPowerhouseConfigTemplate(
  args: BuildPowerhouseConfigTemplateArgs,
): Promise<string> {
  // Ports are assigned per project rather than fixed at 3000/4001, so two
  // projects can run at once. Overridable via PH_SWITCHBOARD_PORT in
  // .env.local, or the CLI flags.
  const ports = deriveProjectPorts(args.name);

  const config: Record<string, unknown> = {
    $schema:
      "https://raw.githubusercontent.com/powerhouse-inc/powerhouse/main/packages/shared/clis/source-config.schema.json",
    documentModelsDir: "./document-models",
    editorsDir: "./editors",
    processorsDir: "./processors",
    subgraphsDir: "./subgraphs",
    studio: { port: ports.studioPort },
    reactor: { port: ports.switchboardPort },
    packages: [],
    packageRegistryUrl: args.packageRegistryUrl ?? DEFAULT_REGISTRY_URL,
    connect: SCAFFOLDED_CONNECT_CONFIG,
  };

  if (args.remoteDrive) {
    config.vetra = { driveUrl: args.remoteDrive };
  }
  // The assistant host (hosts/assistant/host.js) reads its port from here.
  // Fixed rather than name-derived: one agent API per machine is the norm,
  // and the mastra runner defaults to the same port.
  config.assistant = { port: 4910 };

  const withApp = args.appDid ? withAppDid(config, args.appDid) : config;
  return `${JSON.stringify(
    args.renownUrl ? withProjectRenown(withApp, args.renownUrl) : withApp,
    null,
    2,
  )}\n`;
}
