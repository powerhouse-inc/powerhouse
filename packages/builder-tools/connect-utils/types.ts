import type { PowerhouseConfig } from "@powerhousedao/config";
import type { PHConnectRuntimeConfig } from "@powerhousedao/shared/clis";
import type { SelectorManifest } from "@powerhousedao/codegen/index-selectors";
import type { CommonServerOptions } from "vite";

export type IConnectOptions = {
  mode: string;
  dirname: string;
  envDir?: string;
  powerhouseConfig?: PowerhouseConfig;
  watchTimeout?: number;
  /**
   * CLI-supplied connect override. Final (highest precedence) layer of the
   * runtime-config deep-merge ladder applied by `phConfigPlugin`. Forwarded
   * from `ph connect build`'s `--json` + individual `--flag` parsing.
   *
   * Order: DEFAULT_CONNECT_CONFIG < source.connect < cliConnectOverride.
   * Env vars are NOT part of this merge; PH_CONNECT_CONFIG_JSON is applied
   * to the dist file at container start by the Docker entrypoint
   * (operator-wins: concrete values override the baked file, null/omitted
   * keep it; connect.app.basePath excluded).
   */
  cliConnectOverride?: PHConnectRuntimeConfig;
  /**
   * CLI override for the top-level `packageRegistryUrl`. Set when the user
   * passes `--packages-registry` to `ph connect build`; wins over the source
   * value in the emitted runtime config.
   */
  cliPackageRegistryUrl?: string;
  /* Build one bundle that serves under any subpath; base resolved at serve
   * time from a runtime global instead of baked in. Overrides the deploy base. */
  dynamicBase?: boolean;
  /* Path to a custom favicon to bundle (icon.ico, icon.svg or icon.png by type) instead of the default
   * Connect asset. Build input (not runtime config); from
   * `ph connect build --favicon`. Non-absolute paths resolve against the build cwd. */
  favicon?: string;
  /** The routes folder, relative to the project (a host's `runner.routes`);
   * `false` for none. Default: `hosts/connect/routes/` when it exists. */
  routes?: string | false;
  /** Vite's cache folder. Default: Vite's, `node_modules/.vite`; a host's own
   * keeps dev servers running side by side from rewriting each other's deps. */
  cacheDir?: string;
  /**
   * Production vendor: the prebuilt shared-dependency bundle's import map and
   * version table (from `prebuildConnectVendor`). When set on a production
   * build, the shared specifiers are externalized from the app bundle and
   * merged into the page import map. Build input only.
   */
  vendor?: {
    imports: Record<string, string>;
    versions: Record<string, string>;
    /** Base-applied URL of the content-hashed shared-deps module. */
    sharedDeps?: string;
  };
  /** Content digest of the prebuilt reactor worker dir; versions its URLs. */
  reactorWorkerVersion?: string;
  /** Programs already checked while building the local package. */
  indexManifest?: SelectorManifest;
  /** Let the Studio owner serialize environment reloads with replacement and shutdown. */
  scheduleRestart?: (restart: () => Promise<void>) => void;
};

export type ConnectCommonOptions = {
  /* The base path where the app will be deployed. */
  base?: string;
  /* The vite mode to use. Defaults to 'production' */
  mode?: string;
  /* Path to the powerhouse.config.js file to load */
  configFile?: string;
  /* Path to the project root. Defaults to the current directory. */
  projectRoot?: string;
  /* Path to the vite config file to load. Defaults to 'projectRoot/"vite.config.ts' */
  viteConfigFile?: string;
  /* If the local package should be loaded */
  disableLocalPackage?: boolean;
  /* The default drives url to use in connect */
  defaultDrivesUrl?: string[];
  /* The preservation strategy to use on default drives. Defaults to 'preserve-by-url-and-detach'. */
  drivesPreserveStrategy?: "preserve-all" | "preserve-by-url-and-detach";
};

export type ViteDevOptions = Pick<
  CommonServerOptions,
  "port" | "host" | "open" | "cors" | "strictPort"
> & { force?: boolean };

export type ConnectStudioOptions = ConnectCommonOptions & {
  devServerOptions?: ViteDevOptions;
  printUrls?: boolean;
  bindCLIShortcuts?: boolean;
};

export type ConnectBuildOptions = ConnectCommonOptions & {
  /* Output directory. Defaults to 'dist' */
  outDir?: string;
};

export type ConnectPreviewOptions = ConnectCommonOptions &
  Omit<ViteDevOptions, "cors"> & {
    /* Output directory. Defaults to 'dist' */
    outDir?: string;
    printUrls?: boolean;
    bindCLIShortcuts?: boolean;
  };
