# Connect runtime config: internals

How the built `powerhouse.config.json` is produced and how Connect reads it at boot, for work on Connect in this monorepo. The user-facing reference, with every key, the ways to set a value and the deploy-time override, is [Connect runtime config](../academy/docs-next/08-connect/09-runtime-config.md). The reactor and sign-in keys are in [Reactor and sign-in settings](../academy/docs-next/08-connect/10-reactor-and-sign-in-settings.md). The steps to add or change a field are in [`CUSTOMIZING.md`](./CUSTOMIZING.md#runtime-config-fields).

## How `ph connect build` writes the built file

`phConfigPlugin` (`packages/builder-tools/connect-utils/vite-plugins/ph-config.ts`) emits the built `powerhouse.config.json`. It merges the `connect` block in this order, the last winning:

```
DEFAULT_CONNECT_CONFIG  <  source workflows  <  source connect  <  CLI override
```

- `DEFAULT_CONNECT_CONFIG` is in `packages/shared/connect/runtime-config.ts`. The top-level `workflows.enabled` is the fallback for `connect.app.workflowsEnabled`.
- `buildCliConnectOverride` (`clis/ph-cli/src/utils/cli-connect-override.ts`) builds the CLI override from three forms with a fixed precedence, the last winning: `--json`, then the field flags, then a positional `<key> <value>`. The order on the command line doesn't matter.
- `--base`, `--log-level`, `--default-drives-url` and `--drive-preserve-strategy` come from `commonArgs` and carry cmd-ts defaults. The build passes them only when `wasFlagExplicitlyPassed` says the user typed them, so an untyped flag doesn't beat the source value.
- `deepMerge` (`packages/shared/connect/config-loader.ts`) recurses into objects. An array or a primitive replaces the value below it, and `undefined` in a patch leaves the value alone.
- `branding.favicon` is a build input and stays out of the built file.

The top-level `packageRegistryUrl` is `cliPackageRegistryUrl ?? source.packageRegistryUrl` (`packages/builder-tools/connect-utils/vite-config.ts`). `buildRuntimeConfig` writes it only when it is a non-empty string, so an unset value is absent from the built file, not `null`.

`ph connect build --base /connect` writes `connect.app.basePath` and builds the asset URLs for that path. It doesn't touch nginx. The Connect image's entrypoint, `docker/connect-entrypoint.sh`, templates the nginx config from `PH_CONNECT_BASE_PATH` at container start, then merges `PH_CONNECT_CONFIG_JSON` into the built file. It drops `connect.app.basePath` from that payload, because the asset URLs are fixed at build time.

## How Connect reads the file at boot

`apps/connect/main.tsx` awaits `bootConnect()` (`apps/connect/src/boot.tsx`), then imports the app:

```tsx
const root = await bootConnect();
const components = await loadConnectApp(root, () =>
  import("./src/components/app-loader.js"),
);
if (root && components) {
  root.render(<components.AppLoader />);
}
```

`bootConnect` starts the config fetch first, then paints the skeleton, or keeps the prerendered shell when `#root` holds one, while the fetch runs. It warms the app's large modules during the wait. When the fetch fails, it renders a "Connect could not start" error with a Reload button and returns `null`, and `main.tsx` doesn't import the app. If an application module fails to load after the config is ready, `loadConnectApp` replaces the loading screen with a separate error and a Reload button. Modules in the app graph call `getRuntimeConfig()` at module evaluation and throw on an empty cache, so the app graph loads only after the config resolves. The boot module's own imports must not read the config.

`loadRuntimeConfig` in `apps/connect/src/load-runtime-config.ts` calls core's loader in `packages/connect-core/src/runtime/runtime-config.ts` with Connect's built-in plugins. Core's loader:

1. Reads the file through a `ConfigLoader` over a `JsonConfigAdapter` at `${import.meta.env.BASE_URL}powerhouse.config.json`, kept on the Connect registry so every copy of the module shares it. `ConfigLoader` (`packages/shared/connect/config-loader.ts`) deep-merges the file over `DEFAULT_CONNECT_CONFIG` and caches the result. It validates nothing, and top-level keys outside `connect` pass through. `JsonConfigAdapter` (`packages/shared/connect/json-adapter.ts`) uses `fetch` in the browser and `node:fs` in Node.
2. Resolves `${origin}` placeholders against the page's origin, so a served config that names a proxied Switchboard gets absolute URLs.
3. Runs the plugin pipeline over the `connect` block when the config has a `connect.composition`, unless the `pluginRunner` runtime flag turns it off.
4. Loads the active plugins' UI.

After that, `getRuntimeConfig()` returns the cached config synchronously. A reload of the tab evaluates the modules again and fetches the file again, which is how a value written by `ph connect config` takes effect.

## Readers of the config in the SPA

| File | Reads |
| --- | --- |
| `apps/connect/src/connect.config.ts` | The `connect` block behind typed getters, so the rest of the SPA doesn't read dotted paths. |
| `apps/connect/src/hooks/useRegistryPackages.ts` | `packageRegistryUrl`. |
| `apps/connect/src/store/reactor.ts` | `packageRegistryUrl` for `BrowserPackageManager`, `connect.renown.chainId` and `namespace`, and `connect.reactor.featureFlags`, `createSignaturePolicy` and `unsupportedStoredDocuments` for the reactor. |
| `apps/connect/src/components/app.tsx` | `connect.app.offline`, to register or unregister the service worker. |
| `apps/connect/src/utils/storage-namespace.ts` | `connect.instance.namespace` and `storage`. |
| `packages/connect-core/src/runtime/` | `connect.instance.reactorClient`, the reactor client mode. The `multiReactor` and `reactorWorker` booleans only trigger a console warning. |
| `packages/connect-core/src/plugins/composition.ts` | `connect.composition`. |

`git grep -n "getRuntimeConfig()" apps/connect/src packages/connect-core/src` lists the rest.

## Other readers of `powerhouse.config.json`

These read the project's source file, not Connect's built copy:

- Switchboard reads the file with `getConfig` from `@powerhousedao/config/node` (`apps/switchboard/src/server.mts`). Its `packageRegistryUrl` names the registry for HTTP package loading when the `registryUrl` option is unset.
- `ph install`, `ph publish` and `ph unpublish` pick a registry with `resolveRegistryUrl` (`packages/shared/registry/registry.ts`): `--registry`, then `PH_REGISTRY_URL`, then `packageRegistryUrl`, then `DEFAULT_REGISTRY_URL`.

`packageRegistryUrl` sits at the top level, outside `connect`, because these tools share it.
