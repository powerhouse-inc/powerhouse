# PH-CMD CLI Commands (6.4.0-next.14)<br>
This document provides detailed information about the available commands in the PH-CMD CLI. The CLI is published as `ph-cmd` and is invoked with the `ph` command.<br><br>
The Powerhouse CLI (ph-cmd) is a command-line interface tool that provides essential commands for managing Powerhouse projects.
The tool and it's commands are fundamental for creating, building, and running Document Models as a builder in studio mode.<br>
## Table of Contents
- [Init](#init)
- [Use](#use)
- [Update](#update)
- [Self Update](#self-update)
- [Setup Globals](#setup-globals)
- [Use Local](#use-local)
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


## Use
Specify the release version of Powerhouse dependencies to use.
### arguments
#### Tag <br>
Specify the release tag to use for your project. Can be one of: "latest", "staging", "dev", "rc", or "next".<br><br>
**usage:** `[tag]`<br>


### options
#### Tag <br>
Specify the release tag to use for your project. Can be one of: "latest", "staging", "dev", "rc", or "next".<br><br>
**usage:** `--tag, -t <value>`<br>

#### Version <br>
Specify the exact semver release version to use for your project.<br><br>
**usage:** `--version, -v <str>`<br>


### flags
#### Skip Install <br>
Skip running `install` with your package manager<br><br>
**usage:** `--skip-install, -s`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Update
Update your Powerhouse dependencies and installed packages to their latest versions
### flags
#### Skip Install <br>
Skip running `install` with your package manager<br><br>
**usage:** `--skip-install, -s`<br>

#### Update Packages <br>
Auto-update installed packages (powerhouse.config.json) to their newest same-major version<br><br>
**usage:** `--update-packages`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Self Update
Update the globally installed ph to the newest version of its release stream
### options
#### Tag <br>
dist-tag to install (defaults to the running build's stream; e.g. latest, dev, next)<br><br>
**usage:** `--tag, -t <str>`<br>


### flags
#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>


## Setup Globals
Initialize a new global project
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


## Use Local
Use your local `powerhouse` monorepo dependencies the current project.
### arguments
#### Monorepo Path <br>
Path to your local powerhouse monorepo relative to this project<br><br>
**usage:** `[monorepo path]`<br>


### options
#### Path <br>
Path to your local powerhouse monorepo relative to this project<br><br>
**usage:** `--path, -p <str>`<br>


### flags
#### Skip Install <br>
Skip running `install` with `pnpm`<br><br>
**usage:** `--skip-install, -s`<br>

#### Debug <br>
Log arguments passed to this command<br><br>
**usage:** `--debug`<br>

#### Help <br>
show help<br><br>
**usage:** `--help, -h`<br>



