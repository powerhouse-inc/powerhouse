---
title: Hosts and Connect plugins
description: Run Connect as several hosts in `hosts/<name>/host.js` with their own routes, config, ports and plugins, type-check a host's routes, and choose a host's Connect plugins in `runner.plugins`. Read it when one project needs more than one Connect, or to turn a Connect plugin on or off.
---

# Hosts and Connect plugins

A project runs Connect as one or more hosts. Each host is a `hosts/<name>/host.js` file that picks its routes folder, its config, and its plugins. `ph init` writes `host.js` files for the built-in hosts, `connect`, `switchboard`, `vetra`, `desktop`, `assistant`, and `cli`, and a `hosts/README.md` that describes their format. [How hosts work](../11-hosts/01-how-hosts-work.md) explains hosts of every kind, their runners, and their verbs.

## Give a host its own routes

Every host of a project mounts `hosts/connect/routes/` by default. A host picks another folder, or none, with `runner.routes`:

```js
// hosts/lab/host.js
export default {
  name: "lab",
  runner: {
    module: "@powerhousedao/ph-cli/runners/connect",
    // Or false: Connect's routes only.
    routes: "hosts/lab/routes",
  },
};
```

- The folder works like `hosts/connect/routes/`. Its `_app.tsx`, `_app/` routes and overrides apply to that host only.
- `ph run lab dev` and `ph run lab build` write its route tree to `.ph/hosts/lab/routes.gen.ts`. `hosts/connect/routes/` keeps `.ph/connect-routes.gen.ts`.
- `ph build` offers and type-checks `hosts/connect/routes/` only. Another host's folder reaches no other Connect.
- The host's style sheet is `hosts/lab/style.css`, beside its routes folder.

## Type-check a host's routes

1. Exclude the host's folder from the project's `tsconfig.json`.
2. Give the folder its own `tsconfig.json`, which maps the route tree to the host's generated file:

   ```jsonc
   // hosts/lab/routes/tsconfig.json
   {
     "extends": "../../../tsconfig.json",
     "compilerOptions": {
       "noEmit": true,
       "incremental": false,
       // Replaces the project's paths: copy any others the routes import.
       "paths": {
         "@powerhousedao/connect/route-tree": ["../../../.ph/hosts/lab/routes.gen.ts"],
         "@powerhousedao/connect-core/route-tree": ["../../../.ph/hosts/lab/routes.gen.ts"]
       }
     },
     "include": [".", "../../../.ph/hosts/lab/routes.gen.ts"]
   }
   ```

3. Add the folder to `ignorePatterns` in `.oxlintrc.json`. oxlint's type-aware rules check every file against the project's `tsconfig.json`, so they report the host's route ids as errors.
4. Run `tsc -p hosts/lab/routes/tsconfig.json`.

## Run a host

`ph run <host> <verb>` runs a host with its runner. A Connect host takes `dev`, `build` and `serve`:

```bash
ph run lab dev
```

- `build` writes to the host's `runner.outDir`, `.ph/connect-build/dist` by default, as `ph connect build` does. `serve` serves the same folder. `dist/` is the package that `ph build` writes.
- `build` builds the package into `dist/` first, as `ph build` does. On type errors it asks in a terminal whether to build anyway, and stops where it can't ask. `ph run <host> build --ignore-type-errors` builds without asking. A Connect built that way can load and still fail at runtime. Other verbs refuse the flag.
- Each host's dev server keeps its own Vite cache, `node_modules/.vite-<host>`, so `ph vetra` and `ph run lab dev` can run side by side.
- A project made before 6.3 may have no `host.js` files. Write one yourself, as in the preceding examples, or run `ph migrate`.

Each command picks its port from one setting:

| Command | Port | Default |
| --- | --- | --- |
| `ph connect studio` | `--port` | 3000 |
| `ph vetra` | `--connect-port`, else `PH_VETRA_CONNECT_PORT`, else `vetra.connectPort` in `powerhouse.config.json` | 3001 |
| `ph connect preview` | `--port` | 4173 |
| `ph run <host> dev` and `serve` | The host's `runner.port`. The `hosts/connect/host.js` that `ph init` writes reads `studio.port`. | 3000 |

`ph init` writes per-project values to `studio.port` and `vetra.connectPort`, so two projects can run at once.

## Choose a host's plugins

`runner.plugins` in a Connect host lists its Connect plugins. A listed plugin turns its keys of the `connect` config on, and a plugin left out turns them off. The `hosts/connect/host.js` that `ph init` writes lists the generic plugin only.

| Plugin | Keys it owns | Adds |
| --- | --- | --- |
| `@powerhousedao/connect/plugins/generic` | `drives.allowAddDrive`, `drives.sections`, `drives.icons`, `home.background` | Connect's sidebar, home page, drive views, and settings tabs. |
| `@powerhousedao/connect/plugins/sentry` | `sentry.dsn` | Error reports to Sentry. |
| `@powerhousedao/connect/plugins/openpanel` | `openPanel.clientId`, `openPanel.trackUiEvents`, `openPanel.trackOperations` | OpenPanel analytics. |
| `@powerhousedao/connect/plugins/assistant` | `ai.assistantEnabled` | The in-browser AI assistant. |
| `@powerhousedao/connect/plugins/workflows` | `app.workflowsEnabled` | Workflow Studio. |
| `@powerhousedao/vetra-studio/connect` | `app.studioMode` | Vetra Studio's builder features. |

- A plugin's settings go in its entry's `config`, such as `{ module: "@powerhousedao/connect/plugins/generic", config: { allowAddDrive: false } }`. The scaffolded `hosts/connect/host.js` copies them from `powerhouse.config.json`.
- `ph run` warns about a key in the host's `config` whose plugin the host doesn't list. Connect serves the plugin's off value instead.
- A host without `runner.plugins` serves Connect's default composition, worked out from `powerhouse.config.json` at each start.
- Connect skips any other module with a warning. A project can't add its own Connect plugin.

A host that leaves out the generic plugin shows core's views: a header, an index of the drives, a directory listing for a drive without a drive app, and a JSON view for a document without an editor. A plugin's views apply only while a route shows core's view, so a project's route file wins over a plugin. A project route builds on the generic plugin's parts through `@powerhousedao/connect/generic`.
