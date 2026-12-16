# Powerhouse CLI

### Installing the Powerhouse CLI

:::tip
The **Powerhouse CLI tool** is the only essential tool to install on this page. Install it with the command below.

You can find all of the commands on this page, similar to what would displayed when using ph --help or ph _command_ --help.
Use the table of content or the search function to find what you are looking for.

The Powerhouse CLI (`ph-cmd`) is a command-line interface tool that provides essential commands for managing Powerhouse Vetra projects. You can get access to the Powerhouse ecosystem tools by installing them globally.

```bash
pnpm install -g ph-cmd
```

:::

{/* AUTO-GENERATED-CLI-COMMANDS-START */}
{/* This content is automatically generated. Do not edit directly. */}
## Quick Reference

| Command | Description | Example |
|---------|-------------|---------|
| `ph init` | Initialize a new project | `ph init my-project --pnpm` |
| `ph use` | Switch to a release version | `ph use staging` |
| `ph update` | Update dependencies to latest | `ph update` |
| `ph setup-globals` | Initialize global project | `ph setup-globals my-globals` |
| `ph use-local` | Use local monorepo dependencies | `ph use-local ../powerhouse` |

---

### ph-cmd Commands

- [Init](#init)
- [Use](#use)
- [Update](#update)
- [Self Update](#self-update)
- [Setup Globals](#setup-globals)
- [Use Local](#use-local)


## Init
Initialize a new project



---

## Parameters

### Arguments
**Name** - The name of your project. A new directory will be created in your current directory with this name. - Usage: `[name]`




### Options
**Name** - The name of your project. A new directory will be created in your current directory with this name. - Usage: `--name, -n <str>`

**Package Manager** - Package manager that installs the project: `npm`, `pnpm`, `yarn` or `bun`. Defaults to the one that launched ph (npx, pnpm dlx, bunx), else the one that installed ph (unless npm), else bun, then pnpm 10.14 or later if installed, else npm. - Usage: `--package-manager, -p <value>`

**Tag** - Specify the release tag to use for your project. Can be one of: "latest", "staging", "dev", "rc", or "next". - Usage: `--tag, -t <value>`

**Version** - Specify the exact semver release version to use for your project. - Usage: `--version, -v <str>`

**Remote Drive** - Remote drive identifier. - Usage: `--remote-drive, -r <str>`

**Clone** - Path to an existing scaffolded project to clone instead of resolving deps from scratch. Install runs offline from the cloned project's lockfile: pnpm-lock.yaml with pnpm, package-lock.json with npm (other package managers are refused; --version/--tag are ignored). - Usage: `--clone <str>`




### Flags
**Npm** - Use 'npm' as package manager - Usage: `--npm`

**Pnpm** - Use 'pnpm' as package manager - Usage: `--pnpm`

**Yarn** - Use 'yarn' as package manager - Usage: `--yarn`

**Bun** - Use 'bun' as package manager - Usage: `--bun`

**Dev** - Use the `dev` release tag. - Usage: `--dev, -d`

**Staging** - Use the `staging` release tag. - Usage: `--staging, -s`

**Rc** - Use the `rc` release tag. - Usage: `--rc`

**Next** - Use the `next` release tag. - Usage: `--next`

**Uniform Runners** - Deprecated: no longer needed, `ph init` always scaffolds the hosts/ folder. Accepted with a warning; will be removed in a future release. - Usage: `--uniform-runners`

**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Use
Specify the release version of Powerhouse dependencies to use.



---

## Parameters

### Arguments
**Tag** - Specify the release tag to use for your project. Can be one of: "latest", "staging", "dev", "rc", or "next". - Usage: `[tag]`




### Options
**Tag** - Specify the release tag to use for your project. Can be one of: "latest", "staging", "dev", "rc", or "next". - Usage: `--tag, -t <value>`

**Version** - Specify the exact semver release version to use for your project. - Usage: `--version, -v <str>`




### Flags
**Skip Install** - Skip running `install` with your package manager - Usage: `--skip-install, -s`

**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Update
Update your Powerhouse dependencies and installed packages to their latest versions



### Flags
**Skip Install** - Skip running `install` with your package manager - Usage: `--skip-install, -s`

**Update Packages** - Auto-update installed packages (powerhouse.config.json) to their newest same-major version - Usage: `--update-packages`

**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Self Update
Update the globally installed ph to the newest version of its release stream



### Options
**Tag** - dist-tag to install (defaults to the running build's stream; e.g. latest, dev, next) - Usage: `--tag, -t <str>`




### Flags
**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Setup Globals
Initialize a new global project



---

## Parameters

### Arguments
**Name** - The name of your project. A new directory will be created in your current directory with this name. - Usage: `[name]`




### Options
**Name** - The name of your project. A new directory will be created in your current directory with this name. - Usage: `--name, -n <str>`

**Package Manager** - Package manager that installs the project: `npm`, `pnpm`, `yarn` or `bun`. Defaults to the one that launched ph (npx, pnpm dlx, bunx), else the one that installed ph (unless npm), else bun, then pnpm 10.14 or later if installed, else npm. - Usage: `--package-manager, -p <value>`

**Tag** - Specify the release tag to use for your project. Can be one of: "latest", "staging", "dev", "rc", or "next". - Usage: `--tag, -t <value>`

**Version** - Specify the exact semver release version to use for your project. - Usage: `--version, -v <str>`

**Remote Drive** - Remote drive identifier. - Usage: `--remote-drive, -r <str>`

**Clone** - Path to an existing scaffolded project to clone instead of resolving deps from scratch. Install runs offline from the cloned project's lockfile: pnpm-lock.yaml with pnpm, package-lock.json with npm (other package managers are refused; --version/--tag are ignored). - Usage: `--clone <str>`




### Flags
**Npm** - Use 'npm' as package manager - Usage: `--npm`

**Pnpm** - Use 'pnpm' as package manager - Usage: `--pnpm`

**Yarn** - Use 'yarn' as package manager - Usage: `--yarn`

**Bun** - Use 'bun' as package manager - Usage: `--bun`

**Dev** - Use the `dev` release tag. - Usage: `--dev, -d`

**Staging** - Use the `staging` release tag. - Usage: `--staging, -s`

**Rc** - Use the `rc` release tag. - Usage: `--rc`

**Next** - Use the `next` release tag. - Usage: `--next`

**Uniform Runners** - Deprecated: no longer needed, `ph init` always scaffolds the hosts/ folder. Accepted with a warning; will be removed in a future release. - Usage: `--uniform-runners`

**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Use Local
Use your local `powerhouse` monorepo dependencies the current project.



---

## Parameters

### Arguments
**Monorepo Path** - Path to your local powerhouse monorepo relative to this project - Usage: `[monorepo path]`




### Options
**Path** - Path to your local powerhouse monorepo relative to this project - Usage: `--path, -p <str>`




### Flags
**Skip Install** - Skip running `install` with `pnpm` - Usage: `--skip-install, -s`

**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`

### ph-cli Commands

- [Init](#init)
- [Generate](#generate)
- [Generate All](#generate-all)
- [Generate Document Model](#generate-document-model)
- [Generate Editor](#generate-editor)
- [Generate App](#generate-app)
- [Generate Processor](#generate-processor)
- [Generate Subgraph](#generate-subgraph)
- [Generate Piece](#generate-piece)
- [Generate Piece Action](#generate-piece-action)
- [Generate Piece Trigger](#generate-piece-trigger)
- [Generate Migration File](#generate-migration-file)
- [Generate Connect Routes](#generate-connect-routes)
- [Generate Desktop Shell](#generate-desktop-shell)
- [Generate Hosts](#generate-hosts)
- [Vetra](#vetra)
- [Connect](#connect)
- [Connect Studio](#connect-studio)
- [Connect Build](#connect-build)
- [Connect Preview](#connect-preview)
- [Connect Config](#connect-config)
- [Build](#build)
- [Publish](#publish)
- [Unpublish](#unpublish)
- [Access Token](#access-token)
- [Registry Login](#registry-login)
- [Inspect](#inspect)
- [Keyframes](#keyframes)
- [List](#list)
- [Mcp](#mcp)
- [Migrate](#migrate)
- [Model](#model)
- [Model Check](#model-check)
- [Model Inspect](#model-inspect)
- [Switchboard](#switchboard)
- [Login](#login)
- [Logout](#logout)
- [Install](#install)
- [Uninstall](#uninstall)
- [Run](#run)
- [Host](#host)
- [Host Check](#host-check)
- [Host Export](#host-export)


## Init
Initialize a new project



---

## Parameters

### Arguments
**Name** - The name of your project. A new directory will be created in your current directory with this name. - Usage: `[name]`




### Options
**Name** - The name of your project. A new directory will be created in your current directory with this name. - Usage: `--name, -n <str>`

**Package Manager** - Package manager that installs the project: `npm`, `pnpm`, `yarn` or `bun`. Defaults to the one that launched ph (npx, pnpm dlx, bunx), else the one that installed ph (unless npm), else bun, then pnpm 10.14 or later if installed, else npm. - Usage: `--package-manager, -p <value>`

**Tag** - Specify the release tag to use for your project. Can be one of: "latest", "staging", "dev", "rc", or "next". - Usage: `--tag, -t <value>`

**Version** - Specify the exact semver release version to use for your project. - Usage: `--version, -v <str>`

**Remote Drive** - Remote drive identifier. - Usage: `--remote-drive, -r <str>`

**Clone** - Path to an existing scaffolded project to clone instead of resolving deps from scratch. Install runs offline from the cloned project's lockfile: pnpm-lock.yaml with pnpm, package-lock.json with npm (other package managers are refused; --version/--tag are ignored). - Usage: `--clone <str>`




### Flags
**Npm** - Use 'npm' as package manager - Usage: `--npm`

**Pnpm** - Use 'pnpm' as package manager - Usage: `--pnpm`

**Yarn** - Use 'yarn' as package manager - Usage: `--yarn`

**Bun** - Use 'bun' as package manager - Usage: `--bun`

**Dev** - Use the `dev` release tag. - Usage: `--dev, -d`

**Staging** - Use the `staging` release tag. - Usage: `--staging, -s`

**Rc** - Use the `rc` release tag. - Usage: `--rc`

**Next** - Use the `next` release tag. - Usage: `--next`

**Uniform Runners** - Deprecated: no longer needed, `ph init` always scaffolds the hosts/ folder. Accepted with a warning; will be removed in a future release. - Usage: `--uniform-runners`

**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Generate
The generate command creates code for Powerhouse modules. It helps you create new code from scratch, or to re-generate existing code in your project.

## Generate All
Re-generate all modules in the current project



### Flags
**Extract** - Instead of generating code, write a spec for every module into specs/ (one-shot migration to documents-as-source-of-truth) - Usage: `--extract, -x`

**Help** - show help - Usage: `--help, -h`


## Generate Document Model
Generate a document model



### Options
**Document** - Path to a document model spec (.phd or .json) to generate a legacy document model from - Usage: `--document, -d <file>`

**Dir** - Name of the directory of an existing document model to re-generate (my-document-model or document-models/my-document-model) - Usage: `--dir <dir>`

**Name** - Create a document model with this name, with its editor - Usage: `--name, -n <str>`

**Id** - With --name: the document type id, such as acme/todo-list. Defaults to the package name and the kebab-case model name, as in my-package/todo-list - Usage: `--id <str>`

**Extension** - With --name: the file extension of the model's documents, such as tdl; a leading dot is optional. Defaults to the kebab-case model name, as in .todo-list - Usage: `--extension <str>`




### Flags
**All** - Re-generate all existing document models in the current project - Usage: `--all, -a`

**Extract** - Write a powerhouse/document-model spec for each existing document model into specs/document-models/ - Usage: `--extract, -x`

**Force** - With --name: create the document model even if a subgraph of the project already uses its name - Usage: `--force, -f`

**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Generate Editor
Generate a document editor



### Options
**Name** - The name of the document editor to generate - Usage: `--name, -n <str>`

**Document Type** - The document type for the new editor - Usage: `--document-type, -t <str>`

**Document** - Path to a powerhouse/document-editor spec file (.phd or .json) to drive codegen - Usage: `--document, -d <file>`

**Dir** - Name of the directory of an existing editor to re-generate (my-editor or editors/my-editor) - Usage: `--dir <dir>`




### Flags
**All** - Re-generate all existing editors in the current project - Usage: `--all, -a`

**Extract** - Write a powerhouse/document-editor spec for each existing editor into specs/editors/ - Usage: `--extract, -x`

**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Generate App
Generate a drive app



### Options
**Name** - The name of the drive app to generate - Usage: `--name, -n <str>`

**Document Types** - The document types allowed by the new app (repeatable or comma-separated) - Usage: `--document-types <value>, -t=<value>`

**Document** - Path to a powerhouse/app spec file (.phd or .json) to drive codegen - Usage: `--document, -d <file>`

**Dir** - Name of the directory of an existing app to re-generate (my-app or editors/my-app) - Usage: `--dir <dir>`




### Flags
**Disable Drag And Drop** - Do not allow drag and drop in this drive app. - Usage: `--disable-drag-and-drop`

**Default:** `false`
**All** - Re-generate all existing apps in the current project - Usage: `--all, -a`

**Extract** - Write a powerhouse/app spec for each existing drive app into specs/apps/ - Usage: `--extract, -x`

**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Generate Processor
Generate a processor



### Options
**Name** - The name of the processor to generate - Usage: `--name, -n <str>`

**Type** - The type of processor to generate - Usage: `--type <value>`

**Default:** `analytics`
**Document Types** - The document types the processor will run on (repeatable or comma-separated) - Usage: `--document-types <value>, -t=<value>`

**Default:** ``
**Apps** - Whether the processor will run in switchboard (nodejs), connect (browser), or both - Usage: `--apps <value>`

**Default:** `switchboard,connect`
**Document** - Path to a powerhouse/processor spec file (.phd or .json) to drive codegen - Usage: `--document, -d <file>`

**Dir** - Name of the directory of an existing processor to re-generate (my-processor or processors/my-processor) - Usage: `--dir <dir>`




### Flags
**All** - Re-generate all existing processors in the current project - Usage: `--all, -a`

**Extract** - Write a powerhouse/processor spec for each existing processor into specs/processors/ - Usage: `--extract, -x`

**Skip Install** - Don't install the dependencies the command adds to package.json - Usage: `--skip-install`

**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Generate Subgraph
Generate a subgraph



### Options
**Name** - Create a subgraph with this name. A subgraph directory that already exists keeps its form - Usage: `--name, -n <str>`

**Document** - Path to a powerhouse/subgraph spec file (.phd or .json) to generate a legacy subgraph from. A subgraph directory that already exists keeps its form - Usage: `--document, -d <file>`

**Dir** - Name of the directory of an existing subgraph to re-generate (my-subgraph or subgraphs/my-subgraph) - Usage: `--dir <dir>`




### Flags
**All** - Re-generate all existing subgraphs in the current project - Usage: `--all, -a`

**Extract** - Write a powerhouse/subgraph spec for each existing subgraph into specs/subgraphs/ - Usage: `--extract, -x`

**Force** - With --name or --document: create the subgraph even if Switchboard would refuse its name - Usage: `--force, -f`

**Skip Install** - Don't install the dependencies the command adds to package.json - Usage: `--skip-install`

**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Generate Piece
Generate a piece: a connector whose actions and triggers a workflow can call



---

## Parameters

### Arguments
**Name** - The name of the piece to generate. Its directory is the kebab-case of this. - Usage: `[name]`




### Options
**Name** - The name of the piece to generate - Usage: `--name, -n <str>`

**Id** - The piece id, the pieceName a workflow step holds, e.g. @acme/piece-crm. Defaults to one derived from the package name. - Usage: `--id <str>`

**Auth** - The kind of connection the piece asks for - Usage: `--auth <value>`

**Default:** `custom`
**Description** - One line describing what the piece connects to - Usage: `--description <str>`

**Dir** - Name of the directory of an existing piece to re-register (my-piece or pieces/my-piece) - Usage: `--dir <dir>`




### Flags
**All** - Re-register every piece in pieces/: refresh the pieces list and the manifest, and prune what is gone - Usage: `--all, -a`

**Skip Install** - Don't install the dependencies the command adds to package.json - Usage: `--skip-install`

**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Generate Piece Action
Generate an action inside an existing piece



---

## Parameters

### Arguments
**Name** - The name of the action, e.g. get-record - Usage: `[name]`




### Options
**Name** - The name of the action to generate - Usage: `--name, -n <str>`

**Piece** - The piece directory under pieces/ to add the action to. Optional when the project ships exactly one piece. - Usage: `--piece, -p <str>`

**Require Reactor** - Declare reactor access for the action: read, or write (which includes read). The action then gets context.reactor - Usage: `--require-reactor <value>`

**Default Timeout Seconds** - Write defaultTimeoutSeconds: the step timeout used when the workflow sets none - Usage: `--default-timeout-seconds <number>`

**Default Max Attempts** - Write defaultRetry: \{ maxAttempts \}: the attempts (1 is no retry) used when the workflow sets no retry - Usage: `--default-max-attempts <number>`




### Flags
**Skip Install** - Don't install the dependencies the command adds to package.json - Usage: `--skip-install`

**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Generate Piece Trigger
Generate a trigger inside an existing piece



---

## Parameters

### Arguments
**Name** - The name of the trigger, e.g. new-record - Usage: `[name]`




### Options
**Name** - The name of the trigger to generate - Usage: `--name, -n <str>`

**Piece** - The piece directory under pieces/ to add the trigger to. Optional when the project ships exactly one piece. - Usage: `--piece, -p <str>`

**Strategy** - How the trigger fires: polled on a schedule, or delivered to a webhook - Usage: `--strategy <value>`

**Default:** `polling`
**Require Reactor** - Declare reactor access for the trigger: read, or write (which includes read). Its hooks then get context.reactor - Usage: `--require-reactor <value>`




### Flags
**Skip Install** - Don't install the dependencies the command adds to package.json - Usage: `--skip-install`

**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Generate Migration File
Generate a migration file



### Options
**Path *[required]*** - Path to the migration file - Usage: `--path, -p <str>`

**Schema File** - Path to the output file. Defaults to './schema.ts' - Usage: `--schema-file <str>`




### Flags
**Skip Install** - Don't install the dependencies the command adds to package.json - Usage: `--skip-install`

**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Generate Connect Routes
Generate .ph/connect-routes.gen.ts, the route tree hosts/connect/routes/ type-checks against, and fail if a route the package offers imports @powerhousedao/connect



### Flags
**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Generate Desktop Shell
Scaffold a builder-owned desktop identity (hosts/desktop/app.json + icon). `ph run desktop dev|build` then projects it into a native Tauri shell — no Rust.



### Options
**Name** - Product name (window title + macOS app name). Default: the project's package name. - Usage: `--name, -n <str>`

**Identifier** - Reverse-DNS app identifier, e.g. com.acme.app. Default: inc.powerhouse.desktop.&lt;project&gt;. - Usage: `--identifier, -i <str>`




### Flags
**Force** - Overwrite an existing app.json (protects edits by default). - Usage: `--force, -f`

**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Generate Hosts
Generate hosts/&lt;name&gt;/outputs.js + outputs.d.ts (typed $output token trees) for every host whose runner declares outputs, and refresh hosts/types.d.ts. Rerun after changing a producer's runner or declared drives: a stale outputs.js fails the load.



### Flags
**Help** - show help - Usage: `--help, -h`


## Vetra

The vetra command sets up a Vetra development environment for working with Vetra projects.
It starts a Vetra Switchboard and optionally Connect Studio, enabling document collaboration 
and real-time processing with a "Vetra" drive or connection to remote drives.

**What it does:**
- 1. Starts a Vetra Switchboard with a "Vetra" drive for document storage
- 2. Optionally connects to remote drives instead of creating a local drive
- 3. Starts Connect Studio pointing to the Switchboard for user interaction (unless disabled)
- 4. Enables real-time updates, collaboration, and code generation

Default drives:
Connect's default drives resolve to the Vetra drive (and the preview drive
when using --watch), plus any drives configured under
connect.drives.defaultDrives in powerhouse.config.json - de-duplicated by
URL, so configuring project drives does not cost you the Vetra drive.
An explicit --default-drives-url is appended to that list (de-duplicated);
it never replaces the Vetra drive.

Every drive on the local Switchboard:
Studio has no reactor of its own: it reads and writes on the local
Switchboard (connect.instance.reactorClient "remote"), so it lists every
drive there, such as one an agent adds through MCP, and a drive created in
Studio lands there too. Not with --remote-drive, or when the project sets
connect.instance.multiReactor or reactorClient itself.

Preview drive app:
Set vetra.previewDrive.app in powerhouse.config.json to the id of a drive
app, and ph vetra --watch opens the Vetra Preview drive in that app: it sets
the drive's app when it creates the drive and each time it starts. Without
the field the drive keeps the app it has.

One Vetra per project:
A running Vetra is recorded in .ph/vetra-runtime.json (its pid and the
Connect, Switchboard and MCP URLs); a second `ph vetra` prints those and
exits. --restart stops the recorded Vetra first, then starts this one; the
`ph mcp` launcher reconnects to it on its next tool call. Studio restarts
by itself when powerhouse.config.json changes.




### Options
**Switchboard Port** - port to use for the Vetra Switchboard - Usage: `--switchboard-port <number>`

**Connect Port** - port to use for the Vetra Connect - Usage: `--connect-port <number>`

**Remote Drive** - URL of remote drive to connect to (skips switchboard initialization) - Usage: `--remote-drive <str>`

**Drives Public Base** - public base URL for the drive URLs advertised to Connect; each drive is exposed as &lt;base&gt;/d/&lt;slug&gt; instead of `http://localhost:<switchboard-port>/d/<slug>`. Use when the switchboard is reachable through a reverse proxy. - Usage: `--drives-public-base <str>`

**Db Path** - Database path or connection string. Use a `postgres://` URL for Postgres; otherwise treated as a PGlite filesystem path. Leave unset for in-memory PGlite. - Usage: `--db-path <str>`

**Renown Namespace** - Renown localStorage namespace; share it across Connects to share login. - Usage: `--renown-namespace <str>`

**Base** - Base path for the app - Usage: `--base <str>`

**Log Level** - Log level for the application - Usage: `--log-level <value>`

**Environment:** `PH_CONNECT_LOG_LEVEL`
**Default:** `info`
**Packages** - Comma-separated list of package names to load - Usage: `--packages <str>`

**Environment:** `PH_PACKAGES`
**Local Package** - Path to local package to load during development - Usage: `--local-package <str>`

**Environment:** `PH_LOCAL_PACKAGE`
**Default Drives Url** - Comma-separated drive URLs to use as Connect's default drives. - Usage: `--default-drives-url <str>`

**Drive Preserve Strategy** - The preservation strategy to use on default drives - Usage: `--drive-preserve-strategy <value>`

**Default:** `preserve-by-url-and-detach`
**Host** - Expose the server to the network. Pass an IP (e.g. 0.0.0.0) to bind to a specific address. - Usage: `--host <str>`

**Watch Timeout** - Amount of time to wait before a file is considered changed - Usage: `--watch-timeout <number>`

**Default:** `300`
**Https Key File** - path to the ssl key file - Usage: `--https-key-file <str>`

**Https Cert File** - path to the ssl cert file - Usage: `--https-cert-file <str>`

**Remote Drives** - Specify remote drive URLs to use - Usage: `--remote-drives <str>`




### Flags
**Watch** - Enable dynamic loading for document-models and editors in connect-studio and switchboard - Usage: `--watch, -w`

**Default:** `false`
**Logs** - Show additional logs - Usage: `--logs`

**Default:** `false`
**Restart** - Stop this project's running Vetra first (the pid in .ph/vetra-runtime.json), then start - Usage: `--restart`

**Default:** `false`
**Disable Connect** - Skip Connect initialization (only start switchboard and reactor) - Usage: `--disable-connect`

**Default:** `false`
**Interactive** - Enable interactive mode for code generation (requires user confirmation before generating code) - Usage: `--interactive`

**Default:** `false`
**Ignore Local** - Do not load local packages from this project - Usage: `--ignore-local`

**Force** - Force dep pre-optimization regardless of whether deps have changed. - Usage: `--force`

**Debug** - Log arguments passed to this command - Usage: `--debug`

**Open** - Open browser on startup - Usage: `--open`

**Cors** - Enable CORS - Usage: `--cors`

**Strict Port** - Exit if specified port is already in use - Usage: `--strictPort`

**Print Urls** - Print server urls - Usage: `--print-urls`

**Default:** `true`
**Bind Cli Shortcuts** - Bind CLI shortcuts - Usage: `--bind-cli-shortcuts`

**Default:** `true`
**Https** - Use https - Usage: `--https`

**Dev** - enable development mode to load local packages - Usage: `--dev`

**Help** - show help - Usage: `--help, -h`


## Connect
Powerhouse Connect commands. Use with `studio`, `build`, `preview`, or `config`. Defaults to `studio` if not specified.

## Connect Studio
The studio command starts the Connect Studio, a development environment for building
and testing Powerhouse applications. It provides a visual interface for working with
your project.

**What it does:**
- 1. Starts a local Connect Studio server
- 2. Provides a web interface for development
- 3. Allows you to interact with your project components
- 4. Supports various configuration options for customization




### Options
**Port** - Port to run the dev server on. - Usage: `--port <number>`

**Default:** `3000`
**Renown Namespace** - Renown localStorage namespace; share it across Connects to share login. - Usage: `--renown-namespace <str>`

**Base** - Base path for the app - Usage: `--base <str>`

**Log Level** - Log level for the application - Usage: `--log-level <value>`

**Environment:** `PH_CONNECT_LOG_LEVEL`
**Default:** `info`
**Packages** - Comma-separated list of package names to load - Usage: `--packages <str>`

**Environment:** `PH_PACKAGES`
**Local Package** - Path to local package to load during development - Usage: `--local-package <str>`

**Environment:** `PH_LOCAL_PACKAGE`
**Default Drives Url** - Comma-separated drive URLs to use as Connect's default drives. - Usage: `--default-drives-url <str>`

**Drive Preserve Strategy** - The preservation strategy to use on default drives - Usage: `--drive-preserve-strategy <value>`

**Default:** `preserve-by-url-and-detach`
**Host** - Expose the server to the network. Pass an IP (e.g. 0.0.0.0) to bind to a specific address. - Usage: `--host <str>`

**Watch Timeout** - Amount of time to wait before a file is considered changed - Usage: `--watch-timeout <number>`

**Default:** `300`




### Flags
**Ignore Local** - Do not load local packages from this project - Usage: `--ignore-local`

**Force** - Force dep pre-optimization regardless of whether deps have changed. - Usage: `--force`

**Debug** - Log arguments passed to this command - Usage: `--debug`

**Open** - Open browser on startup - Usage: `--open`

**Cors** - Enable CORS - Usage: `--cors`

**Strict Port** - Exit if specified port is already in use - Usage: `--strictPort`

**Print Urls** - Print server urls - Usage: `--print-urls`

**Default:** `true`
**Bind Cli Shortcuts** - Bind CLI shortcuts - Usage: `--bind-cli-shortcuts`

**Default:** `true`
**Help** - show help - Usage: `--help, -h`


## Connect Build
The Connect build command creates a production build with the project's local and
external packages included.

Runtime-config overrides (all combinable — last wins on collision):
  ph connect build                                    Build with the current source config.
  ph connect build &lt;key&gt; &lt;value&gt;                      Build with a positional override applied (e.g. ph connect build connect.renown.url `https://renown.staging`).
  ph connect build --&lt;field&gt; &lt;value&gt;                  Build with a per-field flag override (e.g. --renown-url `https://renown.staging`).
  ph connect build --json '\{"app":\{"workflowsEnabled":true\}\}'
                                                      Build with a bulk override. The payload is the connect.* block
                                                      without the "connect" wrapper; unknown keys are rejected.

Build has no read mode; passing only &lt;key&gt; without &lt;value&gt; errors out (use `ph connect config <key>` to read).

It builds the project's package first, as ph build does. If tsc reports type errors the build
asks whether to go ahead, and stops where it can't ask. --ignore-type-errors builds without
asking; a Connect built that way can load and still fail at runtime.




### Options
**Out Dir** - Output directory - Usage: `--outDir <str>`

**Default:** `.ph/connect-build/dist/`
**Json** - Inline JSON override for the runtime connect.* block, without the "connect" wrapper, e.g. '\{"app":\{"workflowsEnabled":true\},"renown":\{"url":"..."\}\}'. A top-level packageRegistryUrl is also accepted. Validated against the runtime schema (unknown keys fail); deep-merged on top of source powerhouse.config.json. Individual --flag values beat --json on collision. - Usage: `--json <str>`

**Renown Url** - Override connect.renown.url. - Usage: `--renown-url <str>`

**Renown Network Id** - Override connect.renown.networkId. - Usage: `--renown-network-id <str>`

**Renown Chain Id** - Override connect.renown.chainId. - Usage: `--renown-chain-id <number>`

**Renown Namespace** - Renown localStorage namespace; share it across Connects to share login. - Usage: `--renown-namespace <str>`

**Renown Switchboard Url** - Override connect.renown.switchboardUrl. When set, enables in-page Renown sign-in. - Usage: `--renown-switchboard-url <str>`

**Allow Add Drive** - Override connect.drives.allowAddDrive (top-level add-drive toggle). - Usage: `--allow-add-drive <value>`

**External Packages** - Override connect.packages.externalEnabled. - Usage: `--external-packages <value>`

**Workflows** - Override connect.app.workflowsEnabled (load the @powerhousedao/workflow package: workflow + connection documents, their editors and Workflow Studio). - Usage: `--workflows <value>`

**Remote Drives Enabled** - Override connect.drives.sections.remote.enabled (the unified cloud+public section). - Usage: `--remote-drives-enabled <value>`

**Remote Drives Allow Add** - Override connect.drives.sections.remote.allowAdd. - Usage: `--remote-drives-allow-add <value>`

**Remote Drives Allow Delete** - Override connect.drives.sections.remote.allowDelete. - Usage: `--remote-drives-allow-delete <value>`

**Local Drives Enabled** - Override connect.drives.sections.local.enabled. - Usage: `--local-drives-enabled <value>`

**Local Drives Allow Add** - Override connect.drives.sections.local.allowAdd. - Usage: `--local-drives-allow-add <value>`

**Local Drives Allow Delete** - Override connect.drives.sections.local.allowDelete. - Usage: `--local-drives-allow-delete <value>`

**Packages Registry** - Override the top-level packageRegistryUrl. - Usage: `--packages-registry <str>`

**App Name** - Override connect.branding.appName. - Usage: `--app-name <str>`

**Home Background** - Override connect.home.background (the generic plugin's home screen). URL or path to an image, pinned bottom-right; pass an empty string ("") to reset to the bundled gradient. - Usage: `--home-background <str>`

**Sentry Dsn** - Override connect.sentry.dsn (Sentry DSN URL). Pass an empty string ("") to set null and disable Sentry. - Usage: `--sentry-dsn <str>`

**Sentry Env** - Override connect.sentry.env (Sentry environment label). - Usage: `--sentry-env <str>`

**Sentry Tracing Enabled** - Override connect.sentry.tracing (Sentry performance tracing). - Usage: `--sentry-tracing-enabled <value>`

**Favicon** - Path to a favicon file (e.g. .ico) to bundle in place of the default Connect icon. Emitted as icon.ico, or icon.svg/icon.png for those types; resolved relative to the build cwd. - Usage: `--favicon <str>`

**Base** - Base path for the app - Usage: `--base <str>`

**Log Level** - Log level for the application - Usage: `--log-level <value>`

**Environment:** `PH_CONNECT_LOG_LEVEL`
**Default:** `info`
**Packages** - Comma-separated list of package names to load - Usage: `--packages <str>`

**Environment:** `PH_PACKAGES`
**Local Package** - Path to local package to load during development - Usage: `--local-package <str>`

**Environment:** `PH_LOCAL_PACKAGE`
**Default Drives Url** - Comma-separated drive URLs to use as Connect's default drives. - Usage: `--default-drives-url <str>`

**Drive Preserve Strategy** - The preservation strategy to use on default drives - Usage: `--drive-preserve-strategy <value>`

**Default:** `preserve-by-url-and-detach`




---

## Parameters

### Arguments
**Key** - Dotted path inside the runtime config (e.g. connect.renown.url). Pair with &lt;value&gt; to set; pass alone to `ph connect config` to read. - Usage: `[key]`

**Value** - Value to set at &lt;key&gt;. Coerced against the runtime schema (string, bool, number, enum). Arrays and objects require --json instead. - Usage: `[value]`




### Flags
**Dynamic Base** - Build one bundle that serves under any subpath; base resolved at serve time from a runtime global. Overrides --base. - Usage: `--dynamic-base`

**Ignore Type Errors** - Unsafe: build even when tsc reports type errors, without asking. The package can load and still fail at runtime - Usage: `--ignore-type-errors`

**Default:** `false`
**Ignore Local** - Do not load local packages from this project - Usage: `--ignore-local`

**Force** - Force dep pre-optimization regardless of whether deps have changed. - Usage: `--force`

**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Connect Preview
The Connect preview command previews a built Connect project.
NOTE: You must run `ph connect build` first




### Options
**Port** - Port to run the preview server on. - Usage: `--port <number>`

**Default:** `4173`
**Out Dir** - Output directory - Usage: `--outDir <str>`

**Default:** `.ph/connect-build/dist/`
**Base** - Base path for the app - Usage: `--base <str>`

**Log Level** - Log level for the application - Usage: `--log-level <value>`

**Environment:** `PH_CONNECT_LOG_LEVEL`
**Default:** `info`
**Packages** - Comma-separated list of package names to load - Usage: `--packages <str>`

**Environment:** `PH_PACKAGES`
**Local Package** - Path to local package to load during development - Usage: `--local-package <str>`

**Environment:** `PH_LOCAL_PACKAGE`
**Default Drives Url** - Comma-separated drive URLs to use as Connect's default drives. - Usage: `--default-drives-url <str>`

**Drive Preserve Strategy** - The preservation strategy to use on default drives - Usage: `--drive-preserve-strategy <value>`

**Default:** `preserve-by-url-and-detach`
**Host** - Expose the server to the network. Pass an IP (e.g. 0.0.0.0) to bind to a specific address. - Usage: `--host <str>`

**Watch Timeout** - Amount of time to wait before a file is considered changed - Usage: `--watch-timeout <number>`

**Default:** `300`




### Flags
**Ignore Local** - Do not load local packages from this project - Usage: `--ignore-local`

**Force** - Force dep pre-optimization regardless of whether deps have changed. - Usage: `--force`

**Debug** - Log arguments passed to this command - Usage: `--debug`

**Open** - Open browser on startup - Usage: `--open`

**Cors** - Enable CORS - Usage: `--cors`

**Strict Port** - Exit if specified port is already in use - Usage: `--strictPort`

**Print Urls** - Print server urls - Usage: `--print-urls`

**Default:** `true`
**Bind Cli Shortcuts** - Bind CLI shortcuts - Usage: `--bind-cli-shortcuts`

**Default:** `true`
**Help** - show help - Usage: `--help, -h`


## Connect Config
Read or update Connect's runtime configuration (powerhouse.config.json).

Modes (mutually exclusive — positional, --get, --json, and field flags cannot be combined):
  ph connect config                       List the effective connect.* block (defaults &lt; source).
  ph connect config &lt;key&gt;                 Get the value at the dotted path (e.g. ph connect config connect.renown.url).
  ph connect config --get &lt;dotted.path&gt;   Same as positional &lt;key&gt; (kept for backward compat).
  ph connect config &lt;key&gt; &lt;value&gt;         Set a single field and dual-write to source + dist (positional).
  ph connect config --&lt;field&gt; &lt;value&gt;     Set a single field via per-field flag (e.g. --renown-url `https://renown.id`).
  ph connect config --json '\{"renown":\{"url":"…"\}\}'
                                          Bulk-set multiple fields and dual-write. The payload is the connect.*
                                          block without the "connect" wrapper; unknown keys are rejected.

Writes go to:
  - &lt;project&gt;/powerhouse.config.json (source — picked up by the next build)
  - &lt;dist-dir&gt;/powerhouse.config.json (if it exists — the currently-served SPA picks it up on refresh)




### Options
**Get** - Dotted path inside connect.* (e.g. "connect.renown.url") to read the effective value. Mutually exclusive with the set modes. Equivalent to `ph connect config <key>` (positional). - Usage: `--get <str>`

**Dist Dir** - Path to the directory containing the dist powerhouse.config.json. Defaults to the PH_CONNECT_OUTDIR env or `.ph/connect-build/dist/`. - Usage: `--dist-dir <str>`

**Json** - Inline JSON override for the runtime connect.* block, without the "connect" wrapper, e.g. '\{"app":\{"workflowsEnabled":true\},"renown":\{"url":"..."\}\}'. A top-level packageRegistryUrl is also accepted. Validated against the runtime schema (unknown keys fail); deep-merged on top of source powerhouse.config.json. Individual --flag values beat --json on collision. - Usage: `--json <str>`

**Renown Url** - Override connect.renown.url. - Usage: `--renown-url <str>`

**Renown Network Id** - Override connect.renown.networkId. - Usage: `--renown-network-id <str>`

**Renown Chain Id** - Override connect.renown.chainId. - Usage: `--renown-chain-id <number>`

**Renown Namespace** - Renown localStorage namespace; share it across Connects to share login. - Usage: `--renown-namespace <str>`

**Renown Switchboard Url** - Override connect.renown.switchboardUrl. When set, enables in-page Renown sign-in. - Usage: `--renown-switchboard-url <str>`

**Allow Add Drive** - Override connect.drives.allowAddDrive (top-level add-drive toggle). - Usage: `--allow-add-drive <value>`

**External Packages** - Override connect.packages.externalEnabled. - Usage: `--external-packages <value>`

**Workflows** - Override connect.app.workflowsEnabled (load the @powerhousedao/workflow package: workflow + connection documents, their editors and Workflow Studio). - Usage: `--workflows <value>`

**Remote Drives Enabled** - Override connect.drives.sections.remote.enabled (the unified cloud+public section). - Usage: `--remote-drives-enabled <value>`

**Remote Drives Allow Add** - Override connect.drives.sections.remote.allowAdd. - Usage: `--remote-drives-allow-add <value>`

**Remote Drives Allow Delete** - Override connect.drives.sections.remote.allowDelete. - Usage: `--remote-drives-allow-delete <value>`

**Local Drives Enabled** - Override connect.drives.sections.local.enabled. - Usage: `--local-drives-enabled <value>`

**Local Drives Allow Add** - Override connect.drives.sections.local.allowAdd. - Usage: `--local-drives-allow-add <value>`

**Local Drives Allow Delete** - Override connect.drives.sections.local.allowDelete. - Usage: `--local-drives-allow-delete <value>`

**Packages Registry** - Override the top-level packageRegistryUrl. - Usage: `--packages-registry <str>`

**App Name** - Override connect.branding.appName. - Usage: `--app-name <str>`

**Home Background** - Override connect.home.background (the generic plugin's home screen). URL or path to an image, pinned bottom-right; pass an empty string ("") to reset to the bundled gradient. - Usage: `--home-background <str>`

**Sentry Dsn** - Override connect.sentry.dsn (Sentry DSN URL). Pass an empty string ("") to set null and disable Sentry. - Usage: `--sentry-dsn <str>`

**Sentry Env** - Override connect.sentry.env (Sentry environment label). - Usage: `--sentry-env <str>`

**Sentry Tracing Enabled** - Override connect.sentry.tracing (Sentry performance tracing). - Usage: `--sentry-tracing-enabled <value>`

**Base** - Base path for the app - Usage: `--base <str>`

**Log Level** - Log level for the application - Usage: `--log-level <value>`

**Environment:** `PH_CONNECT_LOG_LEVEL`
**Default:** `info`
**Default Drives Url** - Comma-separated drive URLs to use as Connect's default drives. - Usage: `--default-drives-url <str>`

**Drive Preserve Strategy** - The preservation strategy to use on default drives - Usage: `--drive-preserve-strategy <value>`

**Default:** `preserve-by-url-and-detach`




---

## Parameters

### Arguments
**Key** - Dotted path inside the runtime config (e.g. connect.renown.url). Pair with &lt;value&gt; to set; pass alone to `ph connect config` to read. - Usage: `[key]`

**Value** - Value to set at &lt;key&gt;. Coerced against the runtime schema (string, bool, number, enum). Arrays and objects require --json instead. - Usage: `[value]`




### Flags
**Help** - show help - Usage: `--help, -h`


## Build

Build a Powerhouse package for publishing: a browser bundle and a node bundle of its
document models, scalars, editors, subgraphs and processors, type declarations, and its
stylesheet.

Pieces under pieces/ are built too, each into its own self-contained module under
dist/node/pieces/&lt;name&gt;, with a descriptor.json and package.json written beside it and
the piece listed in dist/powerhouse.manifest.json. A piece takes the package's version: an
entry in pieces/index.ts that declares version fails the build. A package that ships only
pieces is an ordinary package: it carries the same boilerplate, and every step above runs
for it too.

tsc runs first. If it reports type errors the build asks whether to go ahead, and stops
where it can't ask. --ignore-type-errors builds without asking; a package built that way
can load and still fail at runtime, so don't publish it.



### Options
**Out Dir** - Where to output the bundled code - Usage: `--out-dir <str>`

**Default:** `dist`




### Flags
**No Shared Deps** - Bundle the shared dependency set instead of externalizing it (default: externalize) - Usage: `--no-shared-deps`

**Default:** `false`
**Ignore Type Errors** - Unsafe: build even when tsc reports type errors, without asking. The package can load and still fail at runtime - Usage: `--ignore-type-errors`

**Default:** `false`
**Release** - Experimental: check every document model as for a release and stop the build, previous output intact, when the check finds them invalid or cannot run; then write the release approval ph publish verifies - Usage: `--release`

**Default:** `false`
**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Publish

Publish a package to the Powerhouse registry. This is a thin wrapper around npm publish
that automatically sets the registry URL.

**What it does:**
- 0. With a release approval from ph build --release (experimental), checks that it matches
   the package and warns when it does not. --require-approval exits 1 instead; it forwards
   only --tag, --access, --otp, --dry-run, --provenance, --json and --loglevel to npm,
   refuses npm configuration in the environment that selects another package
   (npm_config_workspace, npm_config_workspaces, npm_config_include_workspace_root),
   packs the package once, checks that tarball, and publishes that tarball with
   --ignore-scripts, so a file changed after the check is not published
- 1. Resolves the registry URL (--registry flag &gt; PH_REGISTRY_URL env &gt; powerhouse.config.json &gt; default)
- 2. Checks authentication with the registry via npm whoami
- 3. Forwards all additional arguments to npm publish
  



### Options
**Registry** - Registry URL to publish to (overrides config and environment) - Usage: `--registry <str>`




### Flags
**Require Approval** - Experimental: publish only when the release approval that ph build --release wrote matches this package; otherwise exit 1 before contacting the registry. Forwards only --tag, --access, --otp, --dry-run, --provenance, --json and --loglevel to npm, refuses npm configuration in the environment that selects another package (npm_config_workspace, npm_config_workspaces, npm_config_include_workspace_root), and publishes with --ignore-scripts so lifecycle scripts cannot change the files it checked - Usage: `--require-approval`

**Default:** `false`
**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`




---

## Parameters

### Arguments
**Npm Args *[required]*** - Extra arguments forwarded to npm publish (e.g. --tag dev) - Usage: `[...npm-args]`


## Unpublish

Unpublish a package from the Powerhouse registry. This is a thin wrapper around
npm unpublish that automatically targets the Powerhouse registry and never
reaches npmjs.org.

Forms:
  ph unpublish                     # unpublish &lt;name&gt;@&lt;version&gt; from cwd's package.json
  ph unpublish &lt;name&gt;              # unpublish the whole package (all versions)
  ph unpublish &lt;name&gt;@&lt;version&gt;    # unpublish a single version

Flags:
  --registry &lt;url&gt;                 # override registry URL
  --yes, -y                        # skip the confirmation prompt
  



---

## Parameters

### Arguments
**Package Spec** - Package to unpublish: `<name>` (whole package) or `<name>@<version>` (single version). If omitted, uses the current project's `name@version` from package.json. - Usage: `[package-spec]`

**Npm Args *[required]*** - Extra arguments forwarded to npm unpublish - Usage: `[...npm-args]`




### Options
**Registry** - Registry URL to unpublish from (overrides config and environment) - Usage: `--registry <str>`




### Flags
**Yes** - Skip the confirmation prompt - Usage: `--yes, -y`

**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Access Token

The access-token command generates a bearer token for API authentication. This token
can be used to authenticate requests to Powerhouse APIs like reactor-api (Switchboard).

**What it does:**
- 1. Uses your CLI's cryptographic identity (DID) to sign a verifiable credential
- 2. Creates a JWT bearer token with configurable expiration
- 3. Outputs the token to stdout (info to stderr) for easy piping

Prerequisites:
  You must have a cryptographic identity. Run 'ph login' first to:
  - Generate a keypair (stored in .ph/.keypair.json)
  - Optionally link your Ethereum address (stored in .ph/.renown.json)

Token Details:
  The generated token is a JWT (JSON Web Token) containing:
  - Issuer (iss): Your CLI's DID (did:key:...)
  - Subject (sub): Your CLI's DID
  - Credential Subject: Chain ID, network ID, and address (if authenticated)
  - Expiration (exp): Based on --expiry option
  - Audience (aud): If --audience is specified

Output:
- Token information (DID, address, expiry) is printed to stderr
- The token itself is printed to stdout for easy piping/copying

This allows you to use the command in scripts:
  TOKEN=$(ph access-token)
  curl -H "Authorization: Bearer $TOKEN" `http://localhost:4001/graphql`

Usage with APIs:
  Generate token and use with curl
  TOKEN=$(ph access-token --expiry 1d)
  curl -X POST `http://localhost:4001/graphql` \
    -H "Content-Type: application/json" \
    -H "Authorization: Bearer $TOKEN" \
    -d '\{"query": "\{ drives \{ id name \} \}"\}'

  Export as environment variable
  export PH_ACCESS_TOKEN=$(ph access-token)

Notes:
  - Tokens are self-signed using your CLI's private key
  - No network request is made; tokens are generated locally
  - The recipient API must trust your CLI's DID to accept the token
  - For reactor-api, ensure AUTH_ENABLED=true to require authentication




### Options
**Expiry** - Token expiry duration. Supports: "7d" (days), "24h" (hours), "3600" or "3600s" (seconds) - Usage: `--expiry <str>`

**Default:** `7d`
**Audience** - Target audience URL for the token - Usage: `--audience <str>`




### Flags
**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Registry Login

Log in to a Powerhouse registry using your Renown identity. Mints a longer-lived
bearer token (default 30 days) bound to the registry's audience and writes the
token into ~/.npmrc so raw 'npm publish' / 'npm install' work without further
setup.

Prerequisites:
  Run 'ph login' first to establish a Renown identity.

Usage:
  ph registry-login                          # uses powerhouse.config.json / PH_REGISTRY_URL
  ph registry-login --registry `https://registry.vetra.io`
  ph registry-login --expiry 7d
  



### Options
**Registry** - Registry URL to log in to (overrides PH_REGISTRY_URL and powerhouse.config.json) - Usage: `--registry <str>`

**Expiry** - Token expiry — formats: '7d' (days), '24h' (hours), '3600' (seconds). - Usage: `--expiry <str>`

**Default:** `30d`




### Flags
**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Inspect

The inspect command examines and provides detailed information about a Powerhouse package.
It helps you understand the structure, dependencies, and configuration of packages in
your project.

**What it does:**
- 1. Analyzes the specified package
- 2. Retrieves detailed information about its structure and configuration
- 3. Displays package metadata, dependencies, and other relevant information
- 4. Helps troubleshoot package-related issues



---

## Parameters

### Arguments
**Package Name *[required]*** - The name of the package to inspect - Usage: `<package-name>`




### Flags
**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Keyframes

The keyframes command reports on and cleans up the keyframes of a running switchboard,
through its inspection-admin endpoint.

Prerequisites:
  - The host serves inspection-admin (INSPECTION_ADMIN_ENABLED=true).
  - The caller is one of the host's auth admins.
  - The keep rules are in powerhouse.config.json under reactor.keyframes, or in PH_KEYFRAMES.

Run preview first: it only reads. clean then removes the keyframes past each type's keep
count and all keyframes of deleted documents, in small paced statements beside live
traffic. Running it again is safe. A later read that misses a keyframe replays from the
operation log, so a clean-up costs time on cold reads and never changes a document.

The disk only shrinks after reclaim, which rewrites the Keyframe table once the store is
quiet. On PGlite the store answers nothing while it rewrites. On Postgres it says what to
run by hand.




---

## Parameters

### Arguments
**Action *[required]*** - preview: report what a clean-up would remove, without writing. clean: apply the configured keep and remove the keyframes of deleted documents (needs --yes). status: show the latest run and reclaim. cancel: stop a running clean-up. reclaim: rewrite the Keyframe table to give the space back to the disk. - Usage: `<action>`




### Options
**Url** - The switchboard's GraphQL endpoint, e.g. `http://localhost:4001/graphql`. Defaults to reactor.port in powerhouse.config.json. - Usage: `--url <str>`

**Token** - Admin bearer token. Defaults to PH_ACCESS_TOKEN, then a token from your `ph login` identity. Its address must be in the host's auth admins. - Usage: `--token <str>`




### Flags
**Yes** - Confirms a clean or a reclaim; both refuse to run without it. - Usage: `--yes`

**Json** - Print the result as JSON. - Usage: `--json`

**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## List

The list command displays information about installed Powerhouse packages in your project.
It reads the powerhouse.config.json file and shows the packages that are currently installed.

**What it does:**
- 1. Examines your project configuration
- 2. Lists all installed Powerhouse packages
- 3. Provides a clear overview of your project's dependencies
- 4. Helps you manage and track your Powerhouse components




### Flags
**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Mcp

Serve the project's reactor-mcp tools to a coding agent over stdio.

Use it as the MCP server command in .mcp.json, .cursor/mcp.json and
.gemini/settings.json. Tools are listed at once, without waiting for Vetra.
The first tool call connects to the project's running Vetra (found through
.ph/vetra-runtime.json), or starts one in the background and waits for it to
be ready: `ph run vetra --strictPort` when the project has a hosts/vetra
host, else `ph vetra --strictPort --watch`. How the start goes is reported
as MCP progress notifications when the client sent a progressToken, else on
stderr.
Startup failures come back as tool errors carrying Vetra's output, which is
also written to .ph/vetra.log.

Beside reactor-mcp's tools it serves restartVetra, which stops the project's
Vetra, starts it again and returns its URLs. When Vetra restarts some other
way (stopped and started again, or `ph vetra --restart` in a project
without a hosts/vetra host), the next tool call connects to the new one.




### Options
**Project Dir** - Powerhouse project to serve. Defaults to the nearest directory above the working directory that holds powerhouse.config.json. - Usage: `--project-dir <str>`

**Start Timeout** - Seconds to wait for Vetra to answer /ready after starting it on the first tool call - Usage: `--start-timeout <number>`

**Default:** `120`




### Flags
**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Migrate
Run migrations. --document-models and --subgraphs convert legacy document models and legacy subgraphs.



---

## Parameters

### Arguments
**Version** - The version to migrate to. Accepts a valid semver version or `staging`, `dev`, `next`, `latest`. Defaults to the release channel of the project's installed Powerhouse packages. - Usage: `[version]`




### Options
**Version** - The version to migrate to. Accepts a valid semver version or `staging`, `dev`, `next`, `latest`. Defaults to the release channel of the project's installed Powerhouse packages. - Usage: `--version, -v <str>`

**Subgraph** - Convert only the legacy subgraph in this directory of subgraphs/. Repeat it for more directories. Implies --subgraphs. - Usage: `--subgraph <str>`

**Document Model** - Convert only the legacy document model in this directory of the document models directory. Repeat it for more directories. Implies --document-models. - Usage: `--document-model <str>`




### Flags
**Force** - Run migrate from the bundled codegen even if the target version cannot be resolved from the npm registry or differs from the installed ph-cli version. - Usage: `--force, -f`

**Subgraphs** - Convert every legacy subgraph under subgraphs/ into a `Subgraph` class, keeping its schema and resolvers. Each resolver becomes a member of the subgraph class that getSchema calls directly. Resolvers read through ctx.clients.read, resolvers of fields only a mutation reaches write through ctx.clients.write, and other code reads through readClient; each reactorClient use with no faithful rewrite stays and is listed. A separate resolver factory module that nothing else imports and that runs no code as it loads moves into index.ts and is removed, with its imports where index.ts imported it; any other stays loaded in its original order. An untouched scaffold lib.ts that nothing imports is removed. Other files that import the subgraph's SDL get it from schema-sdl.ts. Subgraphs that are already `Subgraph` classes are skipped. A subgraph built with defineIndexSubgraph, or one that cannot keep the same schema, is left as it is, with the reason. The project's tsc then checks the converted resolvers against the schema they serve: each call it rejects, because the resolver's own types disagree with the schema, is cast with a ph migrate comment so it runs as before and the project compiles, and is listed to fix. Upgrades no dependencies and regenerates nothing else. - Usage: `--subgraphs`

**Strict Resolvers** - With --subgraphs or --subgraph: leave the resolver calls tsc rejects without a cast, so the project does not compile until each resolver's types agree with the schema. They are listed either way. - Usage: `--strict-resolvers`

**Document Models** - Convert every legacy document model into one written with defineDocumentModel, keeping each version's definition, reducers and exported names. A model without &lt;name&gt;.json is read from its latest v&lt;N&gt;/gen/document-model.ts. Per version, definition.ts declares the state and inputs, modules/ holds the operations and version.ts lists them; index.ts, schema.ts and names.ts export the names the generated code exported. family.ts materializes every version, and the model's index.ts exports the family and the latest version's names. The custom code of src/ moves into the version's directory. The generated code, src/ and &lt;name&gt;.json are removed, imports of removed files are rewritten, and the document-models barrels are regenerated. A model that cannot keep the same definition, or one without generated code, such as a model written by hand, is left as it is, with the reason. A model written with defineDocumentModel whose operations declare errors in the record form (errors: \{ Name: \{…\} \}) has them rewritten to ph.error declarations in the errors.ts beside each version's definition (v&lt;N&gt;/errors.ts), keeping each error's id, code and description. Upgrades no dependencies. - Usage: `--document-models`

**Rename Conflicting Types** - With --document-models or --document-model: rename a model type that has the name of a scalar, such as Address, by prefixing the model's name (InvoiceAddress), instead of refusing the model. The GraphQL type name changes; the TypeScript name the model's compat exports keeps the old name. - Usage: `--rename-conflicting-types`

**Dry Run** - Print the diff of every file the migration would add, change or delete, and write nothing. It installs nothing and regenerates no code; it lists those steps instead. - Usage: `--dry-run`

**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Model
Check or inspect this package's document models (experimental): `check`, `inspect`.

## Model Check
Check this package's document models through one set of checks:
every model directory in documentModelsDir, whether it stores the &lt;name&gt;.json of
a legacy document model or exports a model from its index.ts. Writes nothing.

`tsc` cannot run these checks: a document model with a definition compiles when
its module is evaluated.

--release (experimental) runs the checks `ph build --release` runs: these,
the release checks, and host validation, which validates every model and the
package's scalars entry as a host that installed the package would.

--prepack (experimental) loads nothing. It reads the release approval
`ph build --release` wrote in .ph/build/release-approval.json and exits 0
when it matches this package, 1 when it does not (missing, unreadable, stale
or refused), naming the reasons, and 2 when it cannot be checked. To stop a
plain `npm publish` too, add it to package.json, then run
`ph build --release` (package.json is published, so the approval covers it):
  "scripts": \{ "prepack": "ph-cli model check --prepack" \}
With --json it prints \{"decision": ..., "reasons": [...]\}.

Exit codes:
  0  ok, or skipped. Skipped means the package has no document model, so
     nothing was checked. Read "status".
  1  invalid. The models were read and at least one is wrong.
  2  failed. The configuration or a module could not be read, the arguments
     are wrong, or the command could not run.

Output:
  ph model check          a readable report on stdout
  ph model check --json   exactly one JSON report on stdout and nothing else
Logs, including what the package's modules print while they load, go to
stderr. When the command cannot run at all, it prints only a message on
stderr and exits 2.

Experimental: the command, its output and the JSON report can change in any release.



### Flags
**Release** - Experimental: check as ph build --release does, with the release checks and host validation over every model. Writes nothing - Usage: `--release`

**Default:** `false`
**Prepack** - Experimental: without loading the package, exit 0 when the release approval ph build --release wrote matches it, 1 when it does not, and 2 when it cannot be checked. For a "prepack" script, so npm publish stops too - Usage: `--prepack`

**Default:** `false`
**Json** - Print exactly one JSON report on stdout and nothing else - Usage: `--json`

**Default:** `false`
**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Model Inspect
Describe this package's document models without checking them: for each
model its digest and compatibility, and for each of its versions the source,
scopes, scalars and operations. With &lt;documentType&gt;@&lt;version&gt;, describe that
version only and add its full definition to the JSON report. Writes nothing.

Exit codes:
  0  ok, or skipped. Skipped means the package has no document model, so
     nothing was checked. Read "status".
  1  invalid. The models were read and at least one is wrong.
  2  failed. The configuration or a module could not be read, the arguments
     are wrong, or the command could not run.

Output:
  ph model inspect          a readable report on stdout
  ph model inspect --json   exactly one JSON report on stdout and nothing else
Logs, including what the package's modules print while they load, go to
stderr. When the command cannot run at all, it prints only a message on
stderr and exits 2.

Experimental: the command, its output and the JSON report can change in any release.



---

## Parameters

### Arguments
**Document Type Version** - Inspect one model version, such as acme/invoice@1 (default: every model) - Usage: `[documentType@version]`




### Flags
**Json** - Print exactly one JSON report on stdout and nothing else - Usage: `--json`

**Default:** `false`
**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Switchboard

The switchboard command starts a local Switchboard instance, which acts as the document
processing engine for Powerhouse projects. It provides the infrastructure for document
models, processors, and real-time updates.

**What it does:**
- 1. Starts a local switchboard server
- 2. Loads document models and processors
- 3. Provides an API for document operations
- 4. Enables real-time document processing
- 5. Can authenticate with remote services using your identity from 'ph login'



### Flags
**Https** - Use https - Usage: `--https`

**Dev** - enable development mode to load local packages - Usage: `--dev`

**Ignore Local** - Do not load local packages from this project - Usage: `--ignore-local`

**Debug** - Log arguments passed to this command - Usage: `--debug`

**Use Identity** - enable identity using keypair from ph login (uses ~/.ph/keypair.json) - Usage: `--use-identity`

**Require Identity** - require existing keypair, fail if not found (implies --use-identity) - Usage: `--require-identity`

**Migrate** - Run database migrations and exit - Usage: `--migrate`

**Migrate Status** - Show migration status and exit - Usage: `--migrate-status`

**Reset** - Wipe the local PGlite switchboard storage after confirmation, then exit - Usage: `--reset`

**Yes** - Skip the interactive confirmation prompt for --reset (required for non-interactive use) - Usage: `--yes, -y`

**Mcp** - enable Mcp route at /mcp - Usage: `--mcp`

**Default:** `true`
**Use Vetra Drive** - Use a Vetra drive - Usage: `--use-vetra-drive`

**Default:** `false`
**Help** - show help - Usage: `--help, -h`




### Options
**Https Key File** - path to the ssl key file - Usage: `--https-key-file <str>`

**Https Cert File** - path to the ssl cert file - Usage: `--https-cert-file <str>`

**Remote Drives** - Specify remote drive URLs to use - Usage: `--remote-drives <str>`

**Packages** - Comma-separated list of package names to load - Usage: `--packages <str>`

**Environment:** `PH_PACKAGES`
**Port** - Port to host the api - Usage: `--port <number>`

**Default:** `4001`
**Base Path** - base path for the API endpoints (overrides BASE_PATH) - Usage: `--base-path <str>`

**Keypair Path** - path to custom keypair file for identity - Usage: `--keypair-path <str>`

**Vetra Drive Id** - Specify a Vetra drive ID - Usage: `--vetra-drive-id <str>`

**Default:** `vetra`
**Db Path** - path to the database - Usage: `--db-path <str>`


## Login

The login command authenticates you with Renown using your Ethereum wallet. This enables
the CLI to act on behalf of your Ethereum identity for authenticated operations.

**What it does:**
- 1. Generates or loads a cryptographic identity (DID) for the CLI
- 2. Opens your browser to the Renown authentication page
- 3. You authorize the CLI's DID to act on behalf of your Ethereum address
- 4. Stores the credentials locally in .ph/.renown.json
  



### Options
**Renown Url** - Renown server URL. - Usage: `--renown-url <str>`

**Environment:** `PH_CONNECT_RENOWN_URL`
**Default:** `https//www.renown.id`
**Timeout** - Authentication timeout in seconds. - Usage: `--timeout <number>`

**Default:** `300`




### Flags
**Logout** - Sign out and clear stored credentials - Usage: `--logout`

**Status** - Show current authentication status - Usage: `--status`

**Show Did** - Show the CLI's DID and exit - Usage: `--show-did`

**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Logout

The logout command removes an existing session created with 'ph login'



### Flags
**Help** - show help - Usage: `--help, -h`


## Install

The install command adds Powerhouse dependencies to your project.

By default it only registers the package in powerhouse.config.json with
provider "registry" — Connect will load it from the registry CDN at runtime.

With --local, the package is also installed into node_modules and marked
as provider "local" — it will be bundled into ph connect build so the
preview works without the registry being reachable.

Resolution order for the registry URL:
  --registry flag &gt; PH_REGISTRY_URL env &gt; powerhouse.config.json &gt; default
  



---

## Parameters

### Arguments
**Dependencies *[required]*** - Names of the dependencies to install - Usage: `[...dependencies]`




### Options
**Registry** - Registry URL to install from (overrides config and environment) - Usage: `--registry <str>`

**Allow Build** - A list of package names that are allowed to run postinstall scripts during installation. - Usage: `--allow-build <str>`

**Package Manager** - Specify the package manager to use for your project. Can be one of: `npm`, `pnpm`, `yarn`, or `bun`. Defaults to your environment package manager. - Usage: `--package-manager, -p <value>`




### Flags
**Local** - Also install packages into node_modules (marks them as provider: "local" so they get bundled into ph connect build) - Usage: `--local`

**Npm** - Use 'npm' as package manager - Usage: `--npm`

**Pnpm** - Use 'pnpm' as package manager - Usage: `--pnpm`

**Yarn** - Use 'yarn' as package manager - Usage: `--yarn`

**Bun** - Use 'bun' as package manager - Usage: `--bun`

**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Uninstall

The uninstall command removes Powerhouse dependencies from your project. It handles the
removal of packages, updates configuration files, and ensures proper cleanup.

**What it does:**
- 1. Uninstalls specified Powerhouse dependencies using your package manager
- 2. Updates powerhouse.config.json to remove the dependencies
- 3. Supports various uninstallation options and configurations
- 4. Works with npm, yarn, yarn@berry, pnpm, pnpm@6, bun, deno package managers




---

## Parameters

### Arguments
**Dependencies *[required]*** - Names of the dependencies to uninstall - Usage: `[...dependencies]`




### Options
**Package Manager** - Specify the package manager to use for your project. Can be one of: `npm`, `pnpm`, `yarn`, or `bun`. Defaults to your environment package manager. - Usage: `--package-manager, -p <value>`




### Flags
**Npm** - Use 'npm' as package manager - Usage: `--npm`

**Pnpm** - Use 'pnpm' as package manager - Usage: `--pnpm`

**Yarn** - Use 'yarn' as package manager - Usage: `--yarn`

**Bun** - Use 'bun' as package manager - Usage: `--bun`

**Debug** - Log arguments passed to this command - Usage: `--debug`

**Help** - show help - Usage: `--help, -h`


## Run
Run a host from the project's hosts/ folder: `ph run <host> [verb]`. The host's own host.js names the runner module; the verb defaults to `run`. Arguments after the verb go to the runner, which names the ones it accepts.



---

## Parameters

### Arguments
**Host *[required]*** - Folder name under hosts/ (e.g. vetra, connect). - Usage: `<host>`

**Verb** - Runner verb (default: run; e.g. dev, build, serve). - Usage: `[verb]`

**Runner Arguments *[required]*** - Arguments for the host's runner (e.g. --port 4001); they win over the host file. - Usage: `[...runner arguments]`




### Flags
**Debug** - Print resolved host/runner/verb before dispatch. - Usage: `--debug`

**Stop** - Stop the project's running instance of this host instead of starting one: it shuts down as on Ctrl-C, and the command returns when it has. - Usage: `--stop`

**Help** - show help - Usage: `--help, -h`




### Options
**Explain** - Explain a resolved aspect instead of running: `--explain drives` prints the merged drive plan with provenance; `--explain outputs` prints what each host produces, the output tokens it reads and the start order they imply. - Usage: `--explain <str>`


## Host
Inspect the project's hosts/: `check`, `export`.

## Host Check
Check a host the way `ph run` would, without starting it: every load, validation, resolution and boot issue, grouped by host file. Exits 1 on any issue. `--env <file>` checks against that file alone.



---

## Parameters

### Arguments
**Host *[required]*** - the host to check (a directory under hosts/) - Usage: `<host>`




### Options
**Env** - check against this env file alone instead of the project .env and the process env - Usage: `--env <str>`

**Verb** - the verb to check at (default: run) - Usage: `--verb <str>`




### Flags
**Help** - show help - Usage: `--help, -h`


## Host Export
Print a host as declared, with every member a compound names, as JSON (tokens unresolved). `--out` writes it to a file instead.



---

## Parameters

### Arguments
**Host *[required]*** - the host to export (a directory under hosts/) - Usage: `<host>`




### Options
**Out** - write the JSON to this file instead of stdout - Usage: `--out <str>`




### Flags
**Help** - show help - Usage: `--help, -h`
{/* AUTO-GENERATED-CLI-COMMANDS-END */}
