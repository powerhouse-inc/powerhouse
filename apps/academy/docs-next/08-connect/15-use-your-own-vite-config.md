---
title: Run Connect with your own Vite config
description: Start Connect's dev server from a project `vite.config.ts` built on `getConnectBaseViteConfig` from `@powerhousedao/builder-tools`, to add Vite plugins or settings. Read it when Connect's dev server needs a Vite plugin that `ph vetra` doesn't load.
---

# Run Connect with your own Vite config

`ph vetra`, `ph connect studio`, `ph run <host> dev` and `ph connect build` build their Vite config with `getConnectBaseViteConfig` from `@powerhousedao/builder-tools`. They never read a `vite.config.ts` in the project. To add a Vite plugin or setting to Connect's dev server, write a `vite.config.ts` on top of the same function and start Vite yourself.

## Write the config

1. Add `@powerhousedao/builder-tools` to the project's dev dependencies, at the version of its other `@powerhousedao` packages. The project already has `vite`.
2. Write `vite.config.ts` in the project root:

   ```ts
   // vite.config.ts
   import { getConnectBaseViteConfig } from "@powerhousedao/builder-tools";
   import { defineConfig, mergeConfig } from "vite";

   export default defineConfig(({ mode }) =>
     mergeConfig(getConnectBaseViteConfig({ mode, dirname: import.meta.dirname }), {
       plugins: [],
     }),
   );
   ```

3. Put your plugins and settings in the object that `mergeConfig` lays over the base.
4. Add a script to `package.json`, such as `"connect:vite": "vite"`, and run it with the project's package manager.

Vite then serves the project's `index.html` and `main.tsx`, which `ph init` writes, with Connect's routes, styles, and packages.

## Options

| Option | Value |
| --- | --- |
| `mode` | Vite's mode. Pass the one Vite gives the config. |
| `dirname` | The project root. Connect reads `powerhouse.config.json` there. |
| `envDir` | The folder of the `.env` files whose `PH_` variables apply. Default `dirname`. |
| `routes` | The routes folder, relative to the project, or `false` for none. Default `hosts/connect/routes/` when it exists. |
| `cacheDir` | Vite's cache folder. Default Vite's own, `node_modules/.vite`. |

## Add DevTools

The `ph` dev servers load the DevTools dock. A dev server of your own loads it only when you add its plugin. Add `@powerhousedao/devtools` to the dev dependencies, then list the plugin:

```ts
// vite.config.ts, the object laid over the base
{
  plugins: [devtoolsVitePlugin({ client: "connect" })],
}
```

Import `devtoolsVitePlugin` from `@powerhousedao/devtools/server`. The plugin runs only in Vite's dev server, not in a build.

## Build with `ph connect build`

Keep `ph connect build` for a production build. Before it builds Connect, it builds the reactor's shared worker and the shared dependencies into the output folder. A plain `vite build` of this config skips both steps.
