# Powerhouse CLI Commands (6.4.0-next.19)<br>
This document provides detailed information about the available commands in the Powerhouse CLI.<br><br>
The Powerhouse CLI (ph-cli) is a command-line interface tool that provides essential commands for managing Powerhouse projects. The tool and it's commands are fundamental for creating, building, and running Document Models as a builder in studio mode.<br>
## Table of Contents
- [Init](#init)
- [Generate](#generate)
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
- [Generate Agent](#generate-agent)
- [Connect](#connect)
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
- [Mutate](#mutate)
- [Login](#login)
- [Logout](#logout)
- [Whoami](#whoami)
- [Identity](#identity)
- [Identity Password](#identity-password)
- [Identity New](#identity-new)
- [Identity App](#identity-app)
- [Credentials](#credentials)
- [Credentials List](#credentials-list)
- [Credentials Withdraw](#credentials-withdraw)
- [Token](#token)
- [Token Create](#token-create)
- [Token Approve](#token-approve)
- [Token List](#token-list)
- [Token Withdraw](#token-withdraw)
- [Install](#install)
- [Uninstall](#uninstall)
- [Run](#run)
- [Host](#host)
- [Host Check](#host-check)
- [Host Export](#host-export)
- [Vetra](#vetra)
<br>
## Init
Initialize a new project
### arguments
#### Name <br>
The name of your project. A new directory will be created in your current directory with this name.<br><br>
**usage:** `[name]`<br>


### options
#### Name <br>
The name of your project. A new directory will be created in your current directory with this name.<br><br>
**usage:** `--name, -n <str>`<br>

#### Package Manager <br>
Package manager that installs the project: `npm`, `pnpm`, `yarn` or `bun`. Defaults to the one that launched ph (npx, pnpm dlx, bunx), else the one that installed ph (unless npm), else bun, then pnpm 10.14 or later if installed, else npm.<br><br>
**usage:** `--package-manager, -p <value>`<br>

#### Tag <br>
Specify the release tag to use for your project. Can be one of: "latest", "staging", "dev", "rc", or "next".<br><br>
**usage:** `--tag, -t <value>`<br>

#### Version <br>
Specify the exact semver release version to use for your project.<br><br>
**usage:** `--version, -v <str>`<br>

#### Remote Drive <br>
Remote drive identifier.<br><br>
**usage:** `--remote-drive, -r <str>`<br>

#### Renown <br>
The Renown this project signs in at, written to auth.renown.url and connect.renown.url. You must be logged in there: ph login --renown-url <url>.<br><br>
**usage:** `--renown <str>`<br>

#### Clone <br>
Path to an existing scaffolded project to clone instead of resolving deps from scratch. Install runs offline from the cloned project's lockfile: pnpm-lock.yaml with pnpm, package-lock.json with npm (other package managers are refused; --version/--tag are ignored).<br><br>
**usage:** `--clone <str>`<br>


### flags
#### Npm <br>
Use 'npm' as package manager<br><br>
**usage:** `--npm`<br>

#### Pnpm <br>
Use 'pnpm' as package manager<br><br>
**usage:** `--pnpm`<br>

#### Yarn <br>
Use 'yarn' as package manager<br><br>
**usage:** `--yarn`<br>

#### Bun <br>
Use 'bun' as package manager<br><br>
**usage:** `--bun`<br>

#### Dev <br>
Use the `dev` release tag.<br><br>
**usage:** `--dev, -d`<br>

#### Staging <br>
Use the `staging` release tag.<br><br>
**usage:** `--staging, -s`<br>

#### Rc <br>
Use the `rc` release tag.<br><br>
**usage:** `--rc`<br>

#### Next <br>
Use the `next` release tag.<br><br>
**usage:** `--next`<br>

#### Uniform Runners <br>
Deprecated: no longer needed, `ph init` always scaffolds the hosts/ folder. Accepted with a warning; will be removed in a future release.<br><br>
**usage:** `--uniform-runners`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Generate
Scaffold a Powerhouse module with a subcommand. Run ph generate document-model --all to refresh existing models, their barrels and the manifest. Pass --dir or --all after the subcommand. If an editor or app has no function named Editor in editor.tsx, generation replaces that file with the scaffold.
## Generate Document Model
Generate a document model
### options
#### Dir <br>
Name of the directory of an existing document model whose exports to update, such as after you add a version (my-document-model or document-models/my-document-model)<br><br>
**usage:** `--dir <dir>`<br>

#### Name <br>
Create a document model with this name, with its editor<br><br>
**usage:** `--name, -n <str>`<br>

#### Id <br>
With --name: the document type id, such as acme/todo-list. Defaults to the package name and the kebab-case model name, as in my-package/todo-list<br><br>
**usage:** `--id <str>`<br>

#### Extension <br>
With --name: the file extension of the model's documents, such as tdl; a leading dot is optional. Defaults to the kebab-case model name, as in .todo-list<br><br>
**usage:** `--extension <str>`<br>


### flags
#### All <br>
Update the exports of all existing document models in the current project<br><br>
**usage:** `--all, -a`<br>

#### Force <br>
With --name: create the document model even if a subgraph of the project already uses its name<br><br>
**usage:** `--force, -f`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Generate Editor
Generate a document editor
### options
#### Name <br>
The name of the document editor to generate<br><br>
**usage:** `--name, -n <str>`<br>

#### Document Type <br>
The document type for the new editor<br><br>
**usage:** `--document-type, -t <str>`<br>

#### Dir <br>
Name of the directory of an existing editor whose exports and codegen files to update (my-editor or editors/my-editor)<br><br>
**usage:** `--dir <dir>`<br>


### flags
#### All <br>
Update the exports and codegen files of all existing editors in the current project<br><br>
**usage:** `--all, -a`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Generate App
Generate a drive app
### options
#### Name <br>
The name of the drive app to generate<br><br>
**usage:** `--name, -n <str>`<br>

#### Document Types <br>
The document types allowed by the new app (repeatable or comma-separated)<br><br>
**usage:** `--document-types <value>, -t=<value>`<br>

#### Dir <br>
Name of the directory of an existing app whose exports and codegen files to update (my-app or editors/my-app)<br><br>
**usage:** `--dir <dir>`<br>


### flags
#### Disable Drag And Drop <br>
Do not allow drag and drop in this drive app.<br><br>
**usage:** `--disable-drag-and-drop`<br>
**default**: `false`
#### All <br>
Update the exports and codegen files of all existing apps in the current project<br><br>
**usage:** `--all, -a`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Generate Processor
Generate a processor
### options
#### Name <br>
The name of the processor to generate<br><br>
**usage:** `--name, -n <str>`<br>

#### Type <br>
The type of processor to generate<br><br>
**usage:** `--type <value>`<br>
**default**: `analytics`
#### Document Types <br>
The document types the processor will run on (repeatable or comma-separated)<br><br>
**usage:** `--document-types <value>, -t=<value>`<br>
**default**: ``
#### Apps <br>
Whether the processor will run in switchboard (nodejs), connect (browser), or both<br><br>
**usage:** `--apps <value>`<br>
**default**: `switchboard,connect`
#### Dir <br>
Name of the directory of an existing processor whose exports and codegen files to update (my-processor or processors/my-processor)<br><br>
**usage:** `--dir <dir>`<br>


### flags
#### All <br>
Update the exports and codegen files of all existing processors in the current project<br><br>
**usage:** `--all, -a`<br>

#### Skip Install <br>
Don't install the dependencies the command adds to package.json<br><br>
**usage:** `--skip-install`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Generate Subgraph
Generate a subgraph
### options
#### Name <br>
Create a subgraph with this name. If it already exists, only its exports are updated<br><br>
**usage:** `--name, -n <str>`<br>

#### Dir <br>
Name of the directory of an existing subgraph whose exports to update (my-subgraph or subgraphs/my-subgraph)<br><br>
**usage:** `--dir <dir>`<br>


### flags
#### All <br>
Update the exports of all existing subgraphs in the current project<br><br>
**usage:** `--all, -a`<br>

#### Force <br>
With --name: create the subgraph even if Switchboard would refuse its name<br><br>
**usage:** `--force, -f`<br>

#### Skip Install <br>
Don't install the dependencies the command adds to package.json<br><br>
**usage:** `--skip-install`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Generate Piece
Generate a piece: a connector whose actions and triggers a workflow can call
### arguments
#### Name <br>
The name of the piece to generate. Its directory is the kebab-case of this.<br><br>
**usage:** `[name]`<br>


### options
#### Name <br>
The name of the piece to generate<br><br>
**usage:** `--name, -n <str>`<br>

#### Id <br>
The piece id, the pieceName a workflow step holds, e.g. @acme/piece-crm. Defaults to one derived from the package name.<br><br>
**usage:** `--id <str>`<br>

#### Auth <br>
The kind of connection the piece asks for<br><br>
**usage:** `--auth <value>`<br>
**default**: `custom`
#### Description <br>
One line describing what the piece connects to<br><br>
**usage:** `--description <str>`<br>

#### Dir <br>
Name of the directory of an existing piece to re-register (my-piece or pieces/my-piece)<br><br>
**usage:** `--dir <dir>`<br>


### flags
#### All <br>
Re-register every piece in pieces/: refresh the pieces list and the manifest, and prune what is gone<br><br>
**usage:** `--all, -a`<br>

#### Skip Install <br>
Don't install the dependencies the command adds to package.json<br><br>
**usage:** `--skip-install`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Generate Piece Action
Generate an action inside an existing piece
### arguments
#### Name <br>
The name of the action, e.g. get-record<br><br>
**usage:** `[name]`<br>


### options
#### Name <br>
The name of the action to generate<br><br>
**usage:** `--name, -n <str>`<br>

#### Piece <br>
The piece directory under pieces/ to add the action to. Optional when the project ships exactly one piece.<br><br>
**usage:** `--piece, -p <str>`<br>

#### Require Reactor <br>
Declare reactor access for the action: read, or write (which includes read). The action then gets context.reactor<br><br>
**usage:** `--require-reactor <value>`<br>

#### Default Timeout Seconds <br>
Write defaultTimeoutSeconds: the step timeout used when the workflow sets none<br><br>
**usage:** `--default-timeout-seconds <number>`<br>

#### Default Max Attempts <br>
Write defaultRetry: { maxAttempts }: the attempts (1 is no retry) used when the workflow sets no retry<br><br>
**usage:** `--default-max-attempts <number>`<br>


### flags
#### Skip Install <br>
Don't install the dependencies the command adds to package.json<br><br>
**usage:** `--skip-install`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Generate Piece Trigger
Generate a trigger inside an existing piece
### arguments
#### Name <br>
The name of the trigger, e.g. new-record<br><br>
**usage:** `[name]`<br>


### options
#### Name <br>
The name of the trigger to generate<br><br>
**usage:** `--name, -n <str>`<br>

#### Piece <br>
The piece directory under pieces/ to add the trigger to. Optional when the project ships exactly one piece.<br><br>
**usage:** `--piece, -p <str>`<br>

#### Strategy <br>
How the trigger fires: polled on a schedule, or delivered to a webhook<br><br>
**usage:** `--strategy <value>`<br>
**default**: `polling`
#### Require Reactor <br>
Declare reactor access for the trigger: read, or write (which includes read). Its hooks then get context.reactor<br><br>
**usage:** `--require-reactor <value>`<br>


### flags
#### Skip Install <br>
Don't install the dependencies the command adds to package.json<br><br>
**usage:** `--skip-install`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Generate Migration File
Generate a migration file
### options
#### Path *[required]*<br>
Path to the migration file<br><br>
**usage:** `--path, -p <str>`<br>

#### Schema File <br>
Path to the output file. Defaults to './schema.ts'<br><br>
**usage:** `--schema-file <str>`<br>


### flags
#### Skip Install <br>
Don't install the dependencies the command adds to package.json<br><br>
**usage:** `--skip-install`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Generate Connect Routes
Generate .ph/connect-routes.gen.ts, the route tree hosts/connect/routes/ type-checks against, and fail if a route the package offers imports @powerhousedao/connect
### flags
#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Generate Desktop Shell
Scaffold a builder-owned desktop identity (hosts/desktop/app.json + icon). `ph run desktop dev|build` then projects it into a native Tauri shell — no Rust.
### options
#### Name <br>
Product name (window title + macOS app name). Default: the project's package name.<br><br>
**usage:** `--name, -n <str>`<br>

#### Identifier <br>
Reverse-DNS app identifier, e.g. com.acme.app. Default: inc.powerhouse.desktop.<project>.<br><br>
**usage:** `--identifier, -i <str>`<br>


### flags
#### Force <br>
Overwrite an existing app.json (protects edits by default).<br><br>
**usage:** `--force, -f`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Generate Hosts
Generate hosts/<name>/outputs.js + outputs.d.ts (typed $output token trees) for every host whose runner declares outputs, and refresh hosts/types.d.ts. Rerun after changing a producer's runner or declared drives: a stale outputs.js fails the load.
### flags
#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Generate Agent
Generate an agent for the project's Cli: its factory agents/<name>.agent.ts, its profile, and once the Cli (cli/index.ts, agents/agent.ts) and the agent host (hosts/agent/host.js). `ph run agent` runs it.
### options
#### Name <br>
Create an agent with this name. Its kebab-case form is the agent id (^[a-z][a-z0-9-]*$) and the file name; an agent that exists is refused<br><br>
**usage:** `--name, -n <str>`<br>

#### Role <br>
main (default): the agent the Cli runs, with memory. sub: a sub-agent another agent delegates to, without memory or workspace of its own<br><br>
**usage:** `--role <value>`<br>
**default**: `main`
#### Parent <br>
With --role sub: the main agent to add the sub-agent to, in the `agents` record of agents/<parent>.agent.ts<br><br>
**usage:** `--parent <str>`<br>


### flags
#### All <br>
Re-sync agents/profiles.json and the manifest from the agents/*.agent.ts files; rewrites no agent file<br><br>
**usage:** `--all, -a`<br>

#### Skip Install <br>
Don't install the dependencies the command adds to package.json<br><br>
**usage:** `--skip-install`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Connect
Powerhouse Connect. `ph connect` runs the project's connect host: it is `ph run connect dev`, as is `ph connect studio`; `ph connect build` is `ph run connect build` and `ph connect preview` is `ph run connect serve`. `ph connect config` reads and writes Connect's runtime configuration.
## Connect Config
Read or update Connect's runtime configuration (powerhouse.config.json).

Modes (mutually exclusive — positional, --get, --json, and field flags cannot be combined):
  ph connect config                       List the effective connect.* block (defaults < source).
  ph connect config <key>                 Get the value at the dotted path (e.g. ph connect config connect.renown.url).
  ph connect config --get <dotted.path>   Same as positional <key> (kept for backward compat).
  ph connect config <key> <value>         Set a single field and dual-write to source + dist (positional).
  ph connect config --<field> <value>     Set a single field via per-field flag (e.g. --renown-url https://renown.id).
  ph connect config --json '{"renown":{"url":"…"}}'
                                          Bulk-set multiple fields and dual-write. The payload is the connect.*
                                          block without the "connect" wrapper; unknown keys are rejected.

Writes go to:
  - <project>/powerhouse.config.json (source — picked up by the next build)
  - <dist-dir>/powerhouse.config.json (if it exists — the currently-served SPA picks it up on refresh)

### options
#### Get <br>
Dotted path inside connect.* (e.g. "connect.renown.url") to read the effective value. Mutually exclusive with the set modes. Equivalent to `ph connect config <key>` (positional).<br><br>
**usage:** `--get <str>`<br>

#### Dist Dir <br>
Path to the directory containing the dist powerhouse.config.json. Defaults to the PH_CONNECT_OUTDIR env or `.ph/connect-build/dist/`.<br><br>
**usage:** `--dist-dir <str>`<br>

#### Json <br>
Inline JSON override for the runtime connect.* block, without the "connect" wrapper, e.g. '{"app":{"workflowsEnabled":true},"renown":{"url":"..."}}'. A top-level packageRegistryUrl is also accepted. Validated against the runtime schema (unknown keys fail); deep-merged on top of source powerhouse.config.json. Individual --flag values beat --json on collision.<br><br>
**usage:** `--json <str>`<br>

#### Renown Url <br>
Override connect.renown.url.<br><br>
**usage:** `--renown-url <str>`<br>

#### Renown Network Id <br>
Override connect.renown.networkId.<br><br>
**usage:** `--renown-network-id <str>`<br>

#### Renown Chain Id <br>
Override connect.renown.chainId.<br><br>
**usage:** `--renown-chain-id <number>`<br>

#### Renown Namespace <br>
Renown localStorage namespace; share it across Connects to share login.<br><br>
**usage:** `--renown-namespace <str>`<br>

#### Renown Switchboard Url <br>
Override connect.renown.switchboardUrl. When set, enables in-page Renown sign-in.<br><br>
**usage:** `--renown-switchboard-url <str>`<br>

#### Allow Add Drive <br>
Override connect.drives.allowAddDrive (top-level add-drive toggle).<br><br>
**usage:** `--allow-add-drive <value>`<br>

#### External Packages <br>
Override connect.packages.externalEnabled.<br><br>
**usage:** `--external-packages <value>`<br>

#### Workflows <br>
Override connect.app.workflowsEnabled (load the @powerhousedao/workflow package: workflow + connection documents, their editors and Workflow Studio).<br><br>
**usage:** `--workflows <value>`<br>

#### Remote Drives Enabled <br>
Override connect.drives.sections.remote.enabled (the unified cloud+public section).<br><br>
**usage:** `--remote-drives-enabled <value>`<br>

#### Remote Drives Allow Add <br>
Override connect.drives.sections.remote.allowAdd.<br><br>
**usage:** `--remote-drives-allow-add <value>`<br>

#### Remote Drives Allow Delete <br>
Override connect.drives.sections.remote.allowDelete.<br><br>
**usage:** `--remote-drives-allow-delete <value>`<br>

#### Local Drives Enabled <br>
Override connect.drives.sections.local.enabled.<br><br>
**usage:** `--local-drives-enabled <value>`<br>

#### Local Drives Allow Add <br>
Override connect.drives.sections.local.allowAdd.<br><br>
**usage:** `--local-drives-allow-add <value>`<br>

#### Local Drives Allow Delete <br>
Override connect.drives.sections.local.allowDelete.<br><br>
**usage:** `--local-drives-allow-delete <value>`<br>

#### Packages Registry <br>
Override the top-level packageRegistryUrl.<br><br>
**usage:** `--packages-registry <str>`<br>

#### App Name <br>
Override connect.branding.appName.<br><br>
**usage:** `--app-name <str>`<br>

#### Home Background <br>
Override connect.home.background (the generic plugin's home screen). URL or path to an image, pinned bottom-right; pass an empty string ("") to reset to the bundled gradient.<br><br>
**usage:** `--home-background <str>`<br>

#### Sentry Dsn <br>
Override connect.sentry.dsn (Sentry DSN URL). Pass an empty string ("") to set null and disable Sentry.<br><br>
**usage:** `--sentry-dsn <str>`<br>

#### Sentry Env <br>
Override connect.sentry.env (Sentry environment label).<br><br>
**usage:** `--sentry-env <str>`<br>

#### Sentry Tracing Enabled <br>
Override connect.sentry.tracing (Sentry performance tracing).<br><br>
**usage:** `--sentry-tracing-enabled <value>`<br>

#### Base <br>
Base path for the app<br><br>
**usage:** `--base <str>`<br>

#### Log Level <br>
Log level for the application<br><br>
**usage:** `--log-level <value>`<br>
**env**: `PH_CONNECT_LOG_LEVEL`<br>**default**: `info`
#### Default Drives Url <br>
Comma-separated drive URLs to use as Connect's default drives.<br><br>
**usage:** `--default-drives-url <str>`<br>

#### Drive Preserve Strategy <br>
The preservation strategy to use on default drives<br><br>
**usage:** `--drive-preserve-strategy <value>`<br>
**default**: `preserve-by-url-and-detach`

### arguments
#### Key <br>
Dotted path inside the runtime config (e.g. connect.renown.url). Pair with <value> to set; pass alone to `ph connect config` to read.<br><br>
**usage:** `[key]`<br>

#### Value <br>
Value to set at <key>. Coerced against the runtime schema (string, bool, number, enum). Arrays and objects require --json instead.<br><br>
**usage:** `[value]`<br>


### flags
#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Build

Build a Powerhouse package for publishing: a browser bundle and a node bundle of its
document models, scalars, editors, subgraphs and processors, type declarations, and its
stylesheet.

Managed index releases require --release --against <file> and a release
authority history selected by PH_INDEX_RELEASE_HISTORY. Supply --index-profile
<file> with --release to check the intended deployment.

Pieces under pieces/ are built too, each into its own self-contained module under
dist/node/pieces/<name>, with a descriptor.json and package.json written beside it and
the piece listed in dist/powerhouse.manifest.json. A piece takes the package's version: an
entry in pieces/index.ts that declares version fails the build. A package that ships only
pieces is an ordinary package: it carries the same boilerplate, and every step above runs
for it too.

tsc runs first. If it reports type errors the build asks whether to go ahead, and stops
where it can't ask. --ignore-type-errors builds without asking; a package built that way
can load and still fail at runtime, so don't publish it.
### options
#### Against <br>
Compare indexes with the last approved index-manifest.json or a verified first-release absence record<br><br>
**usage:** `--against <str>`<br>

#### Index Profile <br>
Check required routes, audiences, capabilities and limits against a data-only deployment profile<br><br>
**usage:** `--index-profile <str>`<br>

#### Out Dir <br>
Where to output the bundled code<br><br>
**usage:** `--out-dir <str>`<br>
**default**: `dist`

### flags
#### No Shared Deps <br>
Bundle the shared dependency set instead of externalizing it (default: externalize)<br><br>
**usage:** `--no-shared-deps`<br>
**default**: `false`
#### Ignore Type Errors <br>
Unsafe: build even when tsc reports type errors, without asking. The package can load and still fail at runtime<br><br>
**usage:** `--ignore-type-errors`<br>
**default**: `false`
#### Release <br>
Experimental: check every document model as for a release and stop the build, previous output intact, when the check finds them invalid or cannot run; then write the release approval ph publish verifies; also refuse a package with a Cli that does not declare @powerhousedao/clint<br><br>
**usage:** `--release`<br>
**default**: `false`
#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Publish

Publish a package to the Powerhouse registry. This is a thin wrapper around npm publish
that automatically sets the registry URL.

This command:
0. With a release approval from ph build --release (experimental), checks that it matches
   the package and warns when it does not. --require-approval exits 1 instead; it forwards
   only --tag, --access, --otp, --dry-run, --provenance, --json and --loglevel to npm,
   refuses npm configuration in the environment that selects another package
   (npm_config_workspace, npm_config_workspaces, npm_config_include_workspace_root),
   packs the package once, checks that tarball, and publishes that tarball with
   --ignore-scripts, so a file changed after the check is not published
1. Resolves the registry URL (--registry flag > PH_REGISTRY_URL env > powerhouse.config.json > default)
2. Checks authentication with the registry via npm whoami
3. Forwards all additional arguments to npm publish
  
### options
#### Registry <br>
Registry URL to publish to (overrides config and environment)<br><br>
**usage:** `--registry <str>`<br>


### flags
#### Require Approval <br>
Experimental: publish only when the release approval that ph build --release wrote matches this package; otherwise exit 1 before contacting the registry. Forwards only --tag, --access, --otp, --dry-run, --provenance, --json and --loglevel to npm, refuses npm configuration in the environment that selects another package (npm_config_workspace, npm_config_workspaces, npm_config_include_workspace_root), and publishes with --ignore-scripts so lifecycle scripts cannot change the files it checked<br><br>
**usage:** `--require-approval`<br>
**default**: `false`
#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


### arguments
#### Npm Args *[required]*<br>
Extra arguments forwarded to npm publish (e.g. --tag dev)<br><br>
**usage:** `[...npm-args]`<br>


## Unpublish

Unpublish a package from the Powerhouse registry. This is a thin wrapper around
npm unpublish that automatically targets the Powerhouse registry and never
reaches npmjs.org.

Forms:
  ph unpublish                     # unpublish <name>@<version> from cwd's package.json
  ph unpublish <name>              # unpublish the whole package (all versions)
  ph unpublish <name>@<version>    # unpublish a single version

Flags:
  --registry <url>                 # override registry URL
  --yes, -y                        # skip the confirmation prompt
  
### arguments
#### Package Spec <br>
Package to unpublish: `<name>` (whole package) or `<name>@<version>` (single version). If omitted, uses the current project's `name@version` from package.json.<br><br>
**usage:** `[package-spec]`<br>

#### Npm Args *[required]*<br>
Extra arguments forwarded to npm unpublish<br><br>
**usage:** `[...npm-args]`<br>


### options
#### Registry <br>
Registry URL to unpublish from (overrides config and environment)<br><br>
**usage:** `--registry <str>`<br>


### flags
#### Yes <br>
Skip the confirmation prompt<br><br>
**usage:** `--yes, -y`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Access Token

The access-token command generates a bearer token for API authentication. This token
can be used to authenticate requests to Powerhouse APIs like reactor-api (Switchboard).

This command:
1. Uses your CLI's cryptographic identity (DID) to sign a verifiable credential
2. Creates a JWT bearer token with configurable expiration
3. Outputs the token to stdout (info to stderr) for easy piping

Prerequisites:
  A Renown login: run 'ph login' first. It logs in at the project's Renown
  (auth.renown.url, else PH_CONNECT_RENOWN_URL, else the default) and keeps the
  login with its session key in ~/.ph/identities/renown, one login per Renown.
  The token is minted from that login's key; without a login the command stops.

Token Details:
  The generated token is a JWT (JSON Web Token) containing:
  - Issuer (iss): Your CLI's DID (did:key:...)
  - Subject (sub): Your CLI's DID
  - Credential Subject: Chain ID, network ID, and address (if authenticated)
  - Expiration (exp): Based on --expiry option
  - Audience (aud): the host --audience names, its URL or host[:port]. It is
    required: a 6.4 host takes a token only when it names that host (F3g).
    --no-audience mints one that names none, for a host older than 6.4
  - The claim phAud, which says the token names its host when it has an aud

Output:
- Token information (DID, address, expiry) is printed to stderr
- The token itself is printed to stdout for easy piping/copying

This allows you to use the command in scripts:
  TOKEN=$(ph access-token --audience http://localhost:4001)
  curl -H "Authorization: Bearer $TOKEN" http://localhost:4001/graphql

Usage with APIs:
  Generate token and use with curl
  TOKEN=$(ph access-token --expiry 1d --audience http://localhost:4001)
  curl -X POST http://localhost:4001/graphql \
    -H "Content-Type: application/json" \
    -H "Authorization: Bearer $TOKEN" \
    -d '{"query": "{ drives { id name } }"}'

  Export as environment variable
  export PH_ACCESS_TOKEN=$(ph access-token --audience http://localhost:4001)

Notes:
  - Tokens are self-signed using your CLI's private key
  - No network request is made; tokens are generated locally
  - The recipient API must trust your CLI's DID to accept the token
  - For reactor-api, ensure AUTH_ENABLED=true to require authentication

### options
#### Expiry <br>
Token expiry duration. Supports: "7d" (days), "24h" (hours), "3600" or "3600s" (seconds)<br><br>
**usage:** `--expiry <str>`<br>
**default**: `7d`
#### Audience <br>
The host the token is for (its aud): its URL or host[:port]. Required, unless --no-audience: a 6.4 host refuses a token that names another host, or none<br><br>
**usage:** `--audience <str>`<br>


### flags
#### No Audience <br>
Mint a token that names no host, for a host older than 6.4: every 6.4 host and the package registry refuse it<br><br>
**usage:** `--no-audience`<br>
**default**: `false`
#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Registry Login

Log in to a Powerhouse registry using your Renown identity. Mints a longer-lived
bearer token (default 30 days) bound to the registry's audience and writes the
token into ~/.npmrc so raw 'npm publish' / 'npm install' work without further
setup.

Prerequisites:
  Run 'ph login' first to establish a Renown identity.

Usage:
  ph registry-login                          # uses powerhouse.config.json / PH_REGISTRY_URL
  ph registry-login --registry https://registry.vetra.io
  ph registry-login --expiry 7d
  
### options
#### Registry <br>
Registry URL to log in to (overrides PH_REGISTRY_URL and powerhouse.config.json)<br><br>
**usage:** `--registry <str>`<br>

#### Expiry <br>
Token expiry — formats: '7d' (days), '24h' (hours), '3600' (seconds).<br><br>
**usage:** `--expiry <str>`<br>
**default**: `30d`

### flags
#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Inspect

The inspect command examines and provides detailed information about a Powerhouse package.
It helps you understand the structure, dependencies, and configuration of packages in
your project.

This command:
1. Analyzes the specified package
2. Retrieves detailed information about its structure and configuration
3. Displays package metadata, dependencies, and other relevant information
4. Helps troubleshoot package-related issues
### arguments
#### Package Name *[required]*<br>
The name of the package to inspect<br><br>
**usage:** `<package-name>`<br>


### flags
#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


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

### arguments
#### Action *[required]*<br>
preview: report what a clean-up would remove, without writing. clean: apply the configured keep and remove the keyframes of deleted documents (needs --yes). status: show the latest run and reclaim. cancel: stop a running clean-up. reclaim: rewrite the Keyframe table to give the space back to the disk.<br><br>
**usage:** `<action>`<br>


### options
#### Url <br>
The switchboard's GraphQL endpoint, e.g. http://localhost:4001/graphql. Defaults to reactor.port in powerhouse.config.json.<br><br>
**usage:** `--url <str>`<br>

#### Token <br>
Admin bearer token. Defaults to PH_ACCESS_TOKEN, then a token from your `ph login` identity. Its address must be in the host's auth admins.<br><br>
**usage:** `--token <str>`<br>


### flags
#### Yes <br>
Confirms a clean or a reclaim; both refuse to run without it.<br><br>
**usage:** `--yes`<br>

#### Json <br>
Print the result as JSON.<br><br>
**usage:** `--json`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## List

The list command displays information about installed Powerhouse packages in your project.
It reads the powerhouse.config.json file and shows the packages that are currently installed.

This command:
1. Examines your project configuration
2. Lists all installed Powerhouse packages
3. Provides a clear overview of your project's dependencies
4. Helps you manage and track your Powerhouse components

### flags
#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Mcp

Serve the project's reactor-mcp tools to a coding agent over stdio.

Use it as the MCP server command in .mcp.json, .cursor/mcp.json and
.gemini/settings.json. Tools are listed at once, without waiting for the
project's dev stack. The first tool call connects to the running one (found
through .ph/vetra-runtime.json), or starts one in the background and waits
for it to be ready: `ph run dev --strictPort`, the project's hosts/dev host
(hosts/vetra in a project that has it and no hosts/dev). How
the start goes is reported as MCP progress notifications when the client sent a progressToken, else on
stderr.
Startup failures come back as tool errors carrying the stack's output, which
is also written to .ph/vetra.log.

Beside reactor-mcp's tools it serves restartVetra, which stops the project's
dev stack, starts it again and returns its URLs. When the stack restarts some
other way (stopped and started again), the next tool call connects to the new
one.

### options
#### Project Dir <br>
Powerhouse project to serve. Defaults to the nearest directory above the working directory that holds powerhouse.config.json.<br><br>
**usage:** `--project-dir <str>`<br>

#### Start Timeout <br>
Seconds to wait for the dev host to answer /ready after starting it on the first tool call<br><br>
**usage:** `--start-timeout <number>`<br>
**default**: `120`

### flags
#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Migrate
Run migrations. `ph migrate` runs the identity step first (what a project kept of identities before Powerhouse 6.4; `--identity` runs it alone), then moves the project to a version. --document-models and --subgraphs convert legacy document models and legacy subgraphs.
### arguments
#### Version <br>
The version to migrate to. Accepts a valid semver version or `staging`, `dev`, `next`, `latest`. Defaults to the release channel of the project's installed Powerhouse packages.<br><br>
**usage:** `[version]`<br>


### options
#### Version <br>
The version to migrate to. Accepts a valid semver version or `staging`, `dev`, `next`, `latest`. Defaults to the release channel of the project's installed Powerhouse packages.<br><br>
**usage:** `--version, -v <str>`<br>

#### Index Mappings <br>
With --subgraphs or --subgraph, check a package-relative JSON file of reviewed candidates, column mappings and prior-release parity fixtures. Keep candidates outside subgraphs/ until apply. PH_INDEX_MIGRATION_TIMEOUT_MS sets the staged definition load timeout (default 300000 ms).<br><br>
**usage:** `--index-mappings <str>`<br>

#### Expect Plan <br>
Apply only the reviewed subgraph migration plan with this digest. A changed plan is blocked. Repeat an applied migration to verify that it is unchanged.<br><br>
**usage:** `--expect-plan <str>`<br>

#### Subgraph <br>
Convert only the legacy subgraph in this directory of subgraphs/. Repeat it for more directories. Implies --subgraphs.<br><br>
**usage:** `--subgraph <str>`<br>

#### Document Model <br>
Convert only the legacy document model in this directory of the document models directory. Repeat it for more directories. Implies --document-models.<br><br>
**usage:** `--document-model <str>`<br>

#### Renown Url <br>
The Renown asked first to withdraw the logins from before 6.4, an http: or https: URL. Defaults to https://www.renown.id, where `ph login` logged in before 6.4; no environment variable sets it. A Renown that never held a login is no proof it is gone, so the step then asks the read models of https://www.renown.id, https://renown-staging.vetra.io and PH_CONNECT_RENOWN_URL (in the environment or the project's .env; 6.3's `ph login` logged in there), and withdraws the login at the one that holds it.<br><br>
**usage:** `--renown-url <str>`<br>


### flags
#### Force <br>
Run migrate from the bundled codegen even if the target version cannot be resolved from the npm registry or differs from the installed ph-cli version.<br><br>
**usage:** `--force, -f`<br>

#### Subgraphs <br>
Convert every legacy subgraph under subgraphs/ into a `Subgraph` class, keeping its schema and resolvers. Each resolver becomes a member of the subgraph class that getSchema calls directly. Resolvers read through ctx.clients.read, resolvers of fields only a mutation reaches write through ctx.clients.write, and other code reads through readClient; each reactorClient use with no faithful rewrite stays and is listed. A separate resolver factory module that nothing else imports and that runs no code as it loads moves into index.ts and is removed, with its imports where index.ts imported it; any other stays loaded in its original order. An untouched scaffold lib.ts that nothing imports is removed. Other files that import the subgraph's SDL get it from schema-sdl.ts. Subgraphs that are already `Subgraph` classes are skipped. For the removed defineIndexSubgraph API, run --subgraphs --dry-run --json first. All legacy index fields in the package need verified source mappings, schema and operation parity before migration can write them. An unproven conversion exits 1 with a repair. The project's tsc then checks the converted resolvers against the schema they serve: each call it rejects, because the resolver's own types disagree with the schema, is cast with a ph migrate comment so it runs as before and the project compiles, and is listed to fix. Upgrades no dependencies and regenerates nothing else.<br><br>
**usage:** `--subgraphs`<br>

#### Json <br>
With --subgraphs or --subgraph, write a single powerhouse.index-migration report to stdout. Use --dry-run first and pass its planDigest with --expect-plan to apply a managed change. Save both reports outside the package. Redirecting apply output to a new file inside the package changes the reviewed inputs.<br><br>
**usage:** `--json`<br>

#### Strict Resolvers <br>
With --subgraphs or --subgraph: leave the resolver calls tsc rejects without a cast, so the project does not compile until each resolver's types agree with the schema. They are listed either way.<br><br>
**usage:** `--strict-resolvers`<br>

#### Document Models <br>
Convert every legacy document model into one written with defineDocumentModel, keeping each version's definition, reducers and exported names. A model without <name>.json is read from its latest v<N>/gen/document-model.ts. Per version, definition.ts declares the state and inputs, modules/ holds the operations and version.ts lists them; index.ts, schema.ts and names.ts export the names the generated code exported. family.ts materializes every version, and the model's index.ts exports the family and the latest version's names. The custom code of src/ moves into the version's directory. The generated code, src/ and <name>.json are removed, imports of removed files are rewritten, and the document-models barrels are regenerated. A model that cannot keep the same definition, or one without generated code, such as a model written by hand, is left as it is, with the reason. A model written with defineDocumentModel whose operations declare errors in the record form (errors: { Name: {…} }) has them rewritten to ph.error declarations in the errors.ts beside each version's definition (v<N>/errors.ts), keeping each error's id, code and description. Upgrades no dependencies.<br><br>
**usage:** `--document-models`<br>

#### Rename Conflicting Types <br>
With --document-models or --document-model: rename a model type that has the name of a scalar, such as Address, by prefixing the model's name (InvoiceAddress), instead of refusing the model. The GraphQL type name changes; the TypeScript name the model's compat exports keeps the old name.<br><br>
**usage:** `--rename-conflicting-types`<br>

#### Identity <br>
Run only the identity step, which `ph migrate` runs first: withdraw at Renown the logins a project and Studio's agent kept before Powerhouse 6.4 and remove them (the switchboard's own key stays), remove the owner claim, the preview's trusted keys and the dead identity settings, write .ph/.gitignore, summarise and remove a 6.3 host's record of unsigned writes, and report who administers the host. A second run has nothing to do. With --dry-run it asks nothing and writes nothing.<br><br>
**usage:** `--identity`<br>

#### Dry Run <br>
Print the diff of every file the migration would add, change or delete, and write nothing. It lists the installs and the other steps it would run instead of running them.<br><br>
**usage:** `--dry-run`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Model
Check or inspect this package's document models (experimental): `check`, `inspect`.
## Model Check
Check this package's document models through one set of checks:
every model directory in documentModelsDir, whether it stores the <name>.json of
a legacy document model or exports a model from its index.ts. Writes nothing.

`tsc` cannot run these checks: a document model with a definition compiles when
its module is evaluated.

--release (experimental) runs the checks `ph build --release` runs: these,
the release checks, and host validation, which validates every model and the
package's scalars entry as a host that installed the package would.

Use --against <file> to compare managed indexes with the accepted manifest
or a verified first-release record. Managed releases require --against and
operator-supplied PH_INDEX_RELEASE_HISTORY. PH_INDEX_RELEASE_LINE selects the
release line (default "default"). Use --index-profile <file> to check a target
deployment's routes, audience references, capabilities and budgets.

--prepack (experimental) loads nothing. It reads the release approval
`ph build --release` wrote in .ph/build/release-approval.json and exits 0
when it matches this package, 1 when it does not (missing, unreadable, stale
or refused), naming the reasons, and 2 when it cannot be checked. To stop a
plain `npm publish` too, add it to package.json, then run
`ph build --release` (package.json is published, so the approval covers it):
  "scripts": { "prepack": "ph-cli model check --prepack" }
With --json it prints {"decision": ..., "reasons": [...]}.

Exit codes:
  0  ok, or skipped. Skipped means the package has no managed definitions, so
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
### options
#### Against <br>
Compare indexes with the last approved index-manifest.json or a verified first-release absence record<br><br>
**usage:** `--against <str>`<br>

#### Index Profile <br>
Check required routes, audiences, capabilities and limits against a data-only deployment profile<br><br>
**usage:** `--index-profile <str>`<br>


### flags
#### Release <br>
Experimental: check as ph build --release does, with the release checks and host validation over every model. Writes nothing<br><br>
**usage:** `--release`<br>
**default**: `false`
#### Prepack <br>
Experimental: without loading the package, exit 0 when the release approval ph build --release wrote matches it, 1 when it does not, and 2 when it cannot be checked. For a "prepack" script, so npm publish stops too<br><br>
**usage:** `--prepack`<br>
**default**: `false`
#### Json <br>
Print exactly one JSON report on stdout and nothing else<br><br>
**usage:** `--json`<br>
**default**: `false`
#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Model Inspect
Describe this package's document models without checking them: for each
model its digest and compatibility, and for each of its versions the source,
scopes, scalars, operations and indexes. A full report also lists package
indexes, restrictions, publications and changes. Use --against <file> with
PH_INDEX_RELEASE_HISTORY for a verified comparison. With <documentType>@<version>,
describe that version only and add its full definition to the JSON report.
Writes nothing.

Exit codes:
  0  ok, or skipped. Skipped means the package has no managed definitions, so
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
### options
#### Against <br>
Compare indexes with the last approved index-manifest.json or a verified first-release absence record<br><br>
**usage:** `--against <str>`<br>


### arguments
#### Document Type Version <br>
Inspect one model version, such as acme/invoice@1 (default: every model)<br><br>
**usage:** `[documentType@version]`<br>


### flags
#### Json <br>
Print exactly one JSON report on stdout and nothing else<br><br>
**usage:** `--json`<br>
**default**: `false`
#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Mutate

Send a change to a document on a switchboard, signed as you (your Renown login or pseudonym, or the
key in PH_IDENTITY_KEY) through ph-cli's own session "ph-cli": a Powerhouse 6.4 host signs nothing
for its callers. The actions are plain objects; no document model is needed but for --create.

  ph mutate <document> <TYPE> [--input <json> | --input-file <file>] [--scope <scope>] [--branch <branch>]
  ph mutate <document> --actions <file.json>
  ph mutate --create <type> [--parent <drive>] [--name <name>]
  ph mutate --delete <document> [--cascade]

The switchboard is --url (its GraphQL endpoint or base URL), else the one this project runs (its run
record). A refusal prints the host's code (UNSIGNED_WRITE and its reason, or another) and its fix.
  
### arguments
#### Document <br>
The document to change: its id or slug<br><br>
**usage:** `[document]`<br>

#### Type <br>
The action's type, as the document model names it (SET_NAME)<br><br>
**usage:** `[TYPE]`<br>


### options
#### Input <br>
The action's input as JSON (default: {})<br><br>
**usage:** `--input <str>`<br>

#### Input File <br>
A file holding the action's input as JSON<br><br>
**usage:** `--input-file <str>`<br>

#### Scope <br>
The action's scope (default: global)<br><br>
**usage:** `--scope <str>`<br>

#### Branch <br>
The branch to write to (default: main)<br><br>
**usage:** `--branch <str>`<br>

#### Actions <br>
A JSON file with the actions to send, in order: an array of { type, input, scope }<br><br>
**usage:** `--actions <str>`<br>

#### Create <br>
Create a document of this type (powerhouse/document-model); its model must be one ph-cli holds: a base model, the project's or a package's in powerhouse.config.json<br><br>
**usage:** `--create <str>`<br>

#### Parent <br>
With --create: the drive (id or slug) to file the new document in<br><br>
**usage:** `--parent <str>`<br>

#### Name <br>
With --create: the new document's name<br><br>
**usage:** `--name <str>`<br>

#### Delete <br>
Delete this document (id or slug); the host removes the links to it and its drive entry<br><br>
**usage:** `--delete <str>`<br>

#### Url <br>
The switchboard: its GraphQL endpoint or base URL (default: the one this project runs, from its run record)<br><br>
**usage:** `--url <str>`<br>


### flags
#### Cascade <br>
With --delete: also delete the documents only it holds (its children)<br><br>
**usage:** `--cascade`<br>

#### Json <br>
Print JSON for scripts<br><br>
**usage:** `--json`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Login

The login command authenticates you with Renown using your Ethereum wallet. This enables
the CLI to act on behalf of your Ethereum identity for authenticated operations.

This command:
1. Generates or loads a cryptographic identity (DID) for the CLI
2. Opens your browser to the Renown authentication page
3. You authorize the CLI's DID to act on behalf of your Ethereum address
4. Stores the login in your home folder (~/.ph/identities/renown), one login per Renown:
   the Renown named with --renown-url, else the project's (auth.renown.url), else
   PH_CONNECT_RENOWN_URL's, else the default. Logins at other Renowns are kept.
  
### options
#### Renown Url <br>
The Renown to log in at. Default: the project's (auth.renown.url), else PH_CONNECT_RENOWN_URL, else https://renown-staging.vetra.io.<br><br>
**usage:** `--renown-url <str>`<br>

#### Timeout <br>
Authentication timeout in seconds.<br><br>
**usage:** `--timeout <number>`<br>
**default**: `300`

### flags
#### Logout <br>
Sign out and clear stored credentials<br><br>
**usage:** `--logout`<br>

#### Status <br>
Show current authentication status<br><br>
**usage:** `--status`<br>

#### Show Did <br>
Show the CLI's DID and exit<br><br>
**usage:** `--show-did`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Logout

The logout command withdraws your Renown login at Renown and deletes it from this computer,
its key included. Your pseudonym acts again.
### options
#### Renown Url <br>
The Renown whose login to show or remove. Default: the project's (auth.renown.url), else PH_CONNECT_RENOWN_URL, else the only login (https://renown-staging.vetra.io among several).<br><br>
**usage:** `--renown-url <str>`<br>


### flags
#### All <br>
Log out at every Renown<br><br>
**usage:** `--all`<br>

#### Force <br>
Delete a login that records no Renown although no Renown this computer knows holds it (a credential left at its Renown is withdrawn with your wallet, on its /me page)<br><br>
**usage:** `--force`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Whoami

Show who acts here: your Renown login when you are logged in (`ph login`), else your
pseudonym, an Ethereum key made without a login and shown as "Anonymous" and a short
address. Reads files only; `--check` also asks Renown whether the login is still valid.
  
### flags
#### Json <br>
Print the identity as JSON<br><br>
**usage:** `--json`<br>

#### Check <br>
Ask Renown whether the login is still valid (network)<br><br>
**usage:** `--check`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


### options
#### Renown Url <br>
The Renown whose login to show or remove. Default: the project's (auth.renown.url), else PH_CONNECT_RENOWN_URL, else the only login (https://renown-staging.vetra.io among several).<br><br>
**usage:** `--renown-url <str>`<br>


## Identity
Your pseudonym, identities for services and the app's own: `password`, `new`, `app`.
## Identity Password
Set, change or remove the password of your pseudonym, in the home folder and in every store it was copied into. Makes the pseudonym when there is none.
### flags
#### Remove <br>
Remove the password: the key is kept readable by your user only<br><br>
**usage:** `--remove`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Identity New
Make an identity for a service: a new Ethereum key, printed as `PH_IDENTITY_KEY=0x...` with the name it signs under (Anonymous 0x1a2b...9f3c). Writes nothing unless --save names a file, which is readable by you only and never overwritten. A process with PH_IDENTITY_KEY set signs its own writes with that key.
### options
#### Label <br>
What the identity is for (the service's name): printed with it and kept in the saved file<br><br>
**usage:** `--label <str>`<br>

#### Save <br>
Write the key to this file, readable by you only, instead of printing it; an existing file is never overwritten<br><br>
**usage:** `--save <str>`<br>


### flags
#### Json <br>
Print the identity as JSON<br><br>
**usage:** `--json`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Identity App
Give this project its app identity once: a did:key founding key in .ph/app.key.json (readable by you only, never committed) and its DID as app.did in powerhouse.config.json. `ph init` does this for new projects. Prints the DID; changes nothing when the project has one, and never makes a second key (a project cloned from its owner has the DID, not the key).
### flags
#### Json <br>
Print the app's identity as JSON<br><br>
**usage:** `--json`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Credentials
The credentials this store's host accepts: `list`, `withdraw`.
## Credentials List

List the credentials this store's host accepts by its own record (`.ph/credentials` in the
data folder): who, the session's label, who wrote it, its expiry and whether it verifies.
  
### options
#### Data Dir <br>
The store's data folder (default: PH_USER_DATA_DIR, else the project)<br><br>
**usage:** `--data-dir <str>`<br>


### flags
#### All <br>
Also list withdrawn credentials<br><br>
**usage:** `--all`<br>

#### Json <br>
Print the records as JSON<br><br>
**usage:** `--json`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Credentials Withdraw

Withdraw credential records by id prefix, address or label. A running host refuses a withdrawn
credential from its next request, and the withdrawal holds after a restart.
  
### arguments
#### Id Address Label *[required]*<br>
Records to withdraw: an id prefix, an address or a label<br><br>
**usage:** `[...id | address | label]`<br>


### flags
#### Expired <br>
Remove expired records and the tombstones of expired ones<br><br>
**usage:** `--expired`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


### options
#### Data Dir <br>
The store's data folder (default: PH_USER_DATA_DIR, else the project)<br><br>
**usage:** `--data-dir <str>`<br>


## Token
Host session tokens for tools that sign nothing themselves: `create`, `approve`, `list`, `withdraw`.
## Token Create

Create a host session token: a token for a tool that signs nothing itself (curl, a script, an MCP
client), with which the host signs that tool's document changes as you, labelled. It runs the host's
OAuth device grant: with a pseudonym it approves the grant itself after asking you; with a Renown
login it opens the host's page, where you approve it with Renown. That works only with a Renown
that signs the token's label: the host refuses one Renown signs under its own label. The token
lives at most 30 days and administers nothing.

Only the token goes to stdout, so a script can keep it:
  TOKEN=$(ph token create --label billing --days 7)
  curl -H "Authorization: Bearer $TOKEN" http://localhost:4001/graphql ...
  
### options
#### Url <br>
The host, as its consent page names it (default: this project's switchboard on localhost)<br><br>
**usage:** `--url <str>`<br>

#### Label <br>
What the session is called, as the operations it signs name it (default: ph token)<br><br>
**usage:** `--label <str>`<br>

#### Days <br>
How many days the token lives, 1 to 30 (default: 30)<br><br>
**usage:** `--days <number>`<br>

#### Replace <br>
A session to withdraw once the new token is issued: its id (or a prefix) or label<br><br>
**usage:** `--replace <str>`<br>

#### Data Dir <br>
The store's data folder (default: PH_USER_DATA_DIR, else the project)<br><br>
**usage:** `--data-dir <str>`<br>


### flags
#### Yes <br>
Approve without asking (for scripts)<br><br>
**usage:** `--yes, -y`<br>

#### Json <br>
Print JSON for scripts<br><br>
**usage:** `--json`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Token Approve

Approve a code a device or tool shows (the host's consent page names this command): shows what you
would allow, asks, then signs the session's credential as your pseudonym. Approve only a code you
started yourself in the last 10 minutes.
  
### arguments
#### Code *[required]*<br>
The code the device or tool shows, e.g. WXYZ-BCDF<br><br>
**usage:** `<code>`<br>


### options
#### Url <br>
The host, as its consent page names it (default: this project's switchboard on localhost)<br><br>
**usage:** `--url <str>`<br>


### flags
#### Yes <br>
Approve without asking (for scripts)<br><br>
**usage:** `--yes, -y`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Token List

List the host sessions of this store (`.ph/host-sessions` in the data folder): label, who, how it
was granted, the client, its dates and last use. With --url, the host's own list of yours.
  
### options
#### Url <br>
The host, as its consent page names it (default: this project's switchboard on localhost)<br><br>
**usage:** `--url <str>`<br>

#### Data Dir <br>
The store's data folder (default: PH_USER_DATA_DIR, else the project)<br><br>
**usage:** `--data-dir <str>`<br>


### flags
#### Json <br>
Print JSON for scripts<br><br>
**usage:** `--json`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Token Withdraw

Withdraw a host session by its id (or a prefix) or label: its tokens are refused from their next
request, and the withdrawal holds after a restart. With --url, at the host, as yourself.
  
### arguments
#### Id Label *[required]*<br>
The session to withdraw: its id (or a prefix) or its label<br><br>
**usage:** `<id | label>`<br>


### options
#### Url <br>
The host, as its consent page names it (default: this project's switchboard on localhost)<br><br>
**usage:** `--url <str>`<br>

#### Data Dir <br>
The store's data folder (default: PH_USER_DATA_DIR, else the project)<br><br>
**usage:** `--data-dir <str>`<br>


### flags
#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Install

The install command adds Powerhouse dependencies to your project.

By default it only registers the package in powerhouse.config.json with
provider "registry" — Connect will load it from the registry CDN at runtime.

With --local, the package is also installed into node_modules and marked
as provider "local" — it will be bundled into ph connect build so the
preview works without the registry being reachable.

Resolution order for the registry URL:
  --registry flag > PH_REGISTRY_URL env > powerhouse.config.json > default
  
### arguments
#### Dependencies *[required]*<br>
Names of the dependencies to install<br><br>
**usage:** `[...dependencies]`<br>


### options
#### Registry <br>
Registry URL to install from (overrides config and environment)<br><br>
**usage:** `--registry <str>`<br>

#### Allow Build <br>
A list of package names that are allowed to run postinstall scripts during installation.<br><br>
**usage:** `--allow-build <str>`<br>

#### Package Manager <br>
Specify the package manager to use for your project. Can be one of: `npm`, `pnpm`, `yarn`, or `bun`. Defaults to your environment package manager.<br><br>
**usage:** `--package-manager, -p <value>`<br>


### flags
#### Local <br>
Also install packages into node_modules (marks them as provider: "local" so they get bundled into ph connect build)<br><br>
**usage:** `--local`<br>

#### Npm <br>
Use 'npm' as package manager<br><br>
**usage:** `--npm`<br>

#### Pnpm <br>
Use 'pnpm' as package manager<br><br>
**usage:** `--pnpm`<br>

#### Yarn <br>
Use 'yarn' as package manager<br><br>
**usage:** `--yarn`<br>

#### Bun <br>
Use 'bun' as package manager<br><br>
**usage:** `--bun`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Uninstall

The uninstall command removes Powerhouse dependencies from your project. It handles the
removal of packages, updates configuration files, and ensures proper cleanup.

This command:
1. Uninstalls specified Powerhouse dependencies using your package manager
2. Updates powerhouse.config.json to remove the dependencies
3. Supports various uninstallation options and configurations
4. Works with npm, yarn, yarn@berry, pnpm, pnpm@6, bun, deno package managers

### arguments
#### Dependencies *[required]*<br>
Names of the dependencies to uninstall<br><br>
**usage:** `[...dependencies]`<br>


### options
#### Package Manager <br>
Specify the package manager to use for your project. Can be one of: `npm`, `pnpm`, `yarn`, or `bun`. Defaults to your environment package manager.<br><br>
**usage:** `--package-manager, -p <value>`<br>


### flags
#### Npm <br>
Use 'npm' as package manager<br><br>
**usage:** `--npm`<br>

#### Pnpm <br>
Use 'pnpm' as package manager<br><br>
**usage:** `--pnpm`<br>

#### Yarn <br>
Use 'yarn' as package manager<br><br>
**usage:** `--yarn`<br>

#### Bun <br>
Use 'bun' as package manager<br><br>
**usage:** `--bun`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Run
Run a host from the project's hosts/ folder: `ph run <host> [verb]`. The host's own host.js names the runner module; the verb defaults to `run`. Arguments after the verb go to the runner, which names the ones it accepts. `ph run <package>/<host>` runs a host that an installed package supplies.
### arguments
#### Host *[required]*<br>
Folder name under hosts/ (e.g. dev, connect), or `<package>/<host>` for one in an installed package's hosts/ (e.g. `@acme/tools/studio`).<br><br>
**usage:** `<host>`<br>

#### Verb <br>
Runner verb (default: run; e.g. dev, build, serve).<br><br>
**usage:** `[verb]`<br>

#### Runner Arguments *[required]*<br>
Arguments for the host's runner (e.g. --port 4001); they win over the host file.<br><br>
**usage:** `[...runner arguments]`<br>


### flags
#### Debug <br>
Print resolved host/runner/verb before dispatch.<br><br>
**usage:** `--debug`<br>

#### Stop <br>
Stop the project's running instance of this host instead of starting one: it shuts down as on Ctrl-C, and the command returns when it has.<br><br>
**usage:** `--stop`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


### options
#### Explain <br>
Explain a resolved aspect instead of running: `--explain drives` prints the merged drive plan with provenance; `--explain outputs` prints what each host produces, the output tokens it reads and the start order they imply.<br><br>
**usage:** `--explain <str>`<br>


## Host
Inspect the project's hosts/: `check`, `export`.
## Host Check
Check a host the way `ph run` would, without starting it: every load, validation, resolution and boot issue, grouped by host file. Exits 1 on any issue. `--env <file>` checks against that file alone.
### arguments
#### Host *[required]*<br>
the host to check (a directory under hosts/)<br><br>
**usage:** `<host>`<br>


### options
#### Env <br>
check against this env file alone instead of the project .env and the process env<br><br>
**usage:** `--env <str>`<br>

#### Verb <br>
the verb to check at (default: run)<br><br>
**usage:** `--verb <str>`<br>


### flags
#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Host Export
Print a host as declared, with every member a compound names, as JSON (tokens unresolved). `--out` writes it to a file instead.
### arguments
#### Host *[required]*<br>
the host to export (a directory under hosts/)<br><br>
**usage:** `<host>`<br>


### options
#### Out <br>
write the JSON to this file instead of stdout<br><br>
**usage:** `--out <str>`<br>


### flags
#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Vetra
Open Vetra Studio: `ph vetra [verb]` is `ph run @powerhousedao/vetra-cli/studio [verb]`, the studio host of the @powerhousedao/vetra-cli package. A project without the package gets it first: `ph vetra` installs it as a devDependency, at this ph-cli's version, with the project's package manager. The runner arguments, --stop and --explain work as for `ph run`. The dev mode that `ph vetra` started before 6.4 (the project's hosts/vetra) is `ph dev`.
### arguments
#### Verb <br>
Verb of the studio host (default: the host's own).<br><br>
**usage:** `[verb]`<br>

#### Runner Arguments *[required]*<br>
Arguments for the studio host's runner, as `ph run` takes them.<br><br>
**usage:** `[...runner arguments]`<br>


### flags
#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>



