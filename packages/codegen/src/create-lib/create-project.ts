import { runCmd, writeFileEnsuringDir } from "@powerhousedao/shared/clis";
import {
  ensureAppKey,
  NotOwnerOnlyError,
} from "@powerhousedao/shared/clis/app-identity";
import chalk from "chalk";
import fs from "node:fs";
import path from "path";
import { gitIgnoreTemplate, withAppDid, withProjectRenown } from "templates";
import { runOxfmt } from "utils";
import {
  applyProjectCustomizations,
  writeAllGeneratedProjectFiles,
  writeGeneratedHostsFiles,
  writeVetraLabsReleaseCaller,
  writeProjectRootFiles,
} from "file-builders";
import {
  commitInitialProjectAndReport,
  type InitialCommitResult,
} from "./initial-commit.js";
import { currentPnpmVersion } from "./utils.js";

// Install recipes for `--clone`. Only managers with a cache-miss-fails
// offline mode are listed; yarn needs an opt-in offline mirror and bun has
// no real offline mode (https://github.com/oven-sh/bun/issues/7956).
type CloneRecipe = { lockfile: string; install: string };
const CLONE_RECIPES: Record<string, CloneRecipe | undefined> = {
  pnpm: {
    lockfile: "pnpm-lock.yaml",
    install: "pnpm install --frozen-lockfile --offline",
  },
  npm: {
    lockfile: "package-lock.json",
    install: "npm ci --offline",
  },
};

/**
 * Mints the project's founding key in `<projectDir>/.ph/app.key.json` and
 * returns its DID. Where the key cannot be made owner-only (exFAT, no
 * `icacls`), init goes on without an identity: it warns and returns undefined.
 */
function mintAppIdentity(projectDir: string): string | undefined {
  try {
    return ensureAppKey(projectDir).did;
  } catch (error) {
    if (!(error instanceof NotOwnerOnlyError)) throw error;
    console.warn(
      chalk.yellow(
        `⚠️ Could not limit .ph/app.key.json to your user, so this project has no app identity yet. Run \`ph identity app\` in it on a disk that can.\n`,
      ),
    );
    return undefined;
  }
}

type CreateProjectArgs = {
  name: string;
  packageManager: string;
  tag?: string;
  version?: string;
  remoteDrive?: string;
  skipGitInit?: boolean;
  skipInstall?: boolean;
  /** The Renown the project signs in at (`ph init --renown`). */
  renownUrl?: string;
  /** The package registry, when not the default: the install's that the Renown names. */
  packageRegistryUrl?: string;
  /**
   * Path to an existing scaffolded project to clone instead of generating +
   * resolving deps from scratch. The clone's source + pnpm-lock.yaml are
   * copied (node_modules is not — it's rebuilt from the lockfile via the warm
   * pnpm store with `pnpm install --frozen-lockfile --offline`). Requires
   * packageManager === "pnpm".
   */
  clone?: string;
};

/** `initialCommit` is undefined when `ph init` did not create the repository. */
export type CreateProjectResult = { initialCommit?: InitialCommitResult };

export async function createProject({
  name,
  packageManager,
  tag,
  version,
  remoteDrive,
  skipGitInit,
  skipInstall,
  clone,
  renownUrl,
  packageRegistryUrl,
}: CreateProjectArgs): Promise<CreateProjectResult> {
  const appPath = path.join(process.cwd(), name);

  if (fs.existsSync(appPath)) {
    throw new Error(
      `⛔ The folder "${name}" already exists in the current directory, please give it another name.`,
    );
  }

  if (clone) {
    return createProjectFromClone({
      name,
      appPath,
      clone,
      packageManager,
      skipGitInit,
      skipInstall,
      remoteDrive,
      ...(renownUrl ? { renownUrl } : {}),
      ...(packageRegistryUrl ? { packageRegistryUrl } : {}),
    });
  }

  // Create a new directory for the project
  console.log(chalk.blue(`▶️ Creating directory for project "${name}"...\n`));
  fs.mkdirSync(appPath);
  process.chdir(appPath);
  console.log(chalk.green(`✅ Project directory created\n`));

  await writeFileEnsuringDir(".gitignore", gitIgnoreTemplate);
  // The app's founding key, before the config that names it. `.ph` is in the
  // .gitignore just written, so the private half is never committed.
  const appDid = mintAppIdentity(appPath);
  if (!skipGitInit) {
    // Create a .gitignore file, then initialize the git repository
    console.log(chalk.blue(`▶️ Initializing git repository...\n`));
    runCmd(`git init`);
    console.log(chalk.green(`\n✅ Git repository initialized\n`));
  }

  // Write the boilerplate files for the project
  console.log(chalk.blue(`▶️ Creating project boilerplate files...\n`));
  await writeProjectRootFiles({
    name,
    tag,
    version,
    remoteDrive,
    packageManager,
    ...(renownUrl ? { renownUrl } : {}),
    ...(packageRegistryUrl ? { packageRegistryUrl } : {}),
    ...(appDid ? { appDid } : {}),
  });
  await writeAllGeneratedProjectFiles();
  // Must run last: it edits files `writeAllGeneratedProjectFiles` just created.
  await applyProjectCustomizations({ name, projectDir: appPath, remoteDrive });
  await writeGeneratedHostsFiles(appPath, name);
  await writeReleaseCaller(appPath, packageManager);
  console.log(chalk.green(`✅ Project boilerplate files created\n`));

  if (!skipInstall) {
    // Install the project dependencies with the specified package manager
    console.log(
      chalk.blue(
        `▶️ Installing project dependencies with ${packageManager}...\n`,
      ),
    );
    const extra =
      packageManager === "pnpm" ? " --config.minimum-release-age=0" : "";
    runCmd(`${packageManager} install${extra}`);
    console.log(chalk.green(`\n✅ Project dependencies installed\n`));
  }

  // Use the installed version of `oxfmt` to format the generated code
  console.log(chalk.blue(`▶️ Formatting boilerplate project files...\n`));
  await runOxfmt();
  console.log(chalk.green(`✅ Boilerplate files formatted\n`));

  const initialCommit = skipGitInit
    ? undefined
    : commitInitialProjectAndReport(appPath);

  // Project creation complete
  console.log(chalk.bold(`🎉 Successfully created project "${name}" 🎉\n`));
  return { initialCommit };
}

/**
 * Fast path for `ph init --clone <path>`: copy an already-scaffolded project's
 * source + lockfile (NOT node_modules), re-apply the per-project
 * customizations, then rebuild node_modules with
 * `pnpm install --frozen-lockfile --offline`. pnpm materializes the tree from
 * the warm store via clone/hardlink — far faster and ~0 extra disk vs a fresh
 * resolve+install, and the lockfile guarantees an identical dependency set.
 * Requires the cloned project's packages to be present in the local pnpm
 * store (which is the case in an image where the source was scaffolded at
 * build).
 */
async function createProjectFromClone(args: {
  name: string;
  appPath: string;
  clone: string;
  packageManager: string;
  skipGitInit?: boolean;
  skipInstall?: boolean;
  remoteDrive?: string;
  renownUrl?: string;
  packageRegistryUrl?: string;
}): Promise<CreateProjectResult> {
  const {
    name,
    appPath,
    clone,
    packageManager,
    skipGitInit,
    skipInstall,
    remoteDrive,
  } = args;
  // --clone needs a package manager with a hard-offline install mode that
  // refuses to hit the network on a cache miss. pnpm and npm qualify; yarn
  // and bun do not (bun has no offline flag at all — cache misses silently
  // re-fetch).
  const recipe = CLONE_RECIPES[packageManager];
  if (!recipe) {
    throw new Error(
      `⛔ --clone is only compatible with --pnpm or --npm (got "${packageManager}").`,
    );
  }
  const clonePath = path.resolve(process.cwd(), clone);
  if (!fs.existsSync(clonePath) || !fs.statSync(clonePath).isDirectory()) {
    throw new Error(
      `⛔ Clone source "${clone}" not found (resolved to "${clonePath}"). Pass a path to an existing scaffolded project.`,
    );
  }
  if (!fs.existsSync(path.join(clonePath, recipe.lockfile))) {
    throw new Error(
      `⛔ Clone source "${clone}" has no ${recipe.lockfile}. --clone with --${packageManager} requires a committed lockfile.`,
    );
  }

  // Copy source + lockfile only; node_modules is rebuilt from the store below,
  // and the source's .git is irrelevant (we re-init fresh).
  console.log(chalk.blue(`▶️ Cloning project from "${clone}"...\n`));
  fs.cpSync(clonePath, appPath, {
    recursive: true,
    filter: (src) => {
      // The source's `.ph` holds its identity and stores: the clone is a new app.
      if (src === path.join(clonePath, ".ph")) return false;
      const base = path.basename(src);
      // Skip deps (rebuilt from the lockfile), git history (re-init'd), and
      // build artifacts (regenerated) so the new project starts clean.
      return (
        base !== "node_modules" &&
        base !== ".git" &&
        base !== "dist" &&
        !base.endsWith(".tsbuildinfo")
      );
    },
  });
  console.log(chalk.green(`✅ Project files cloned\n`));

  if (!skipGitInit) {
    console.log(chalk.blue(`▶️ Initializing git repository...\n`));
    runCmd(`git init`, { cwd: appPath });
    console.log(chalk.green(`\n✅ Git repository initialized\n`));
  }

  console.log(chalk.blue(`▶️ Applying project customizations...\n`));
  await applyProjectCustomizations({ name, projectDir: appPath, remoteDrive });
  {
    // A clone is a new app: it gets a founding key of its own, and the
    // source's `app.did` gives way to it (or goes, when no key can be made).
    const appDid = mintAppIdentity(appPath);
    // The private half must never reach the initial commit, whatever the
    // source's .gitignore says.
    const ignoreFile = path.join(appPath, ".gitignore");
    const ignored = fs.existsSync(ignoreFile)
      ? fs.readFileSync(ignoreFile, "utf8")
      : "";
    if (
      !ignored.split(/\r?\n/).some((line) => /^\/?\.ph\/?$/.test(line.trim()))
    ) {
      fs.appendFileSync(
        ignoreFile,
        `${ignored === "" || ignored.endsWith("\n") ? "" : "\n"}.ph\n`,
      );
    }
    const file = path.join(appPath, "powerhouse.config.json");
    let config = JSON.parse(fs.readFileSync(file, "utf8")) as Record<
      string,
      unknown
    >;
    if (appDid) {
      config = withAppDid(config, appDid);
    } else {
      delete config.app;
    }
    // The clone's own Renown gives way to the one ph init was given, and its
    // registry to that Renown's install's.
    if (args.renownUrl) config = withProjectRenown(config, args.renownUrl);
    if (args.packageRegistryUrl) {
      config = { ...config, packageRegistryUrl: args.packageRegistryUrl };
    }
    fs.writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
  }
  // seedUserOwnedFile semantics: adds hosts/ to clones that lack it,
  // preserves it where the clone source already carried one.
  await writeGeneratedHostsFiles(appPath, name);
  await writeReleaseCaller(appPath, packageManager);
  console.log(chalk.green(`✅ Project customizations applied\n`));

  if (!skipInstall) {
    // Rebuild node_modules from the lockfile, offline, via the warm cache.
    console.log(
      chalk.blue(`▶️ Installing dependencies from lockfile (offline)...\n`),
    );
    runCmd(recipe.install, { cwd: appPath });
    console.log(chalk.green(`\n✅ Dependencies installed from lockfile\n`));
  }

  const initialCommit = skipGitInit
    ? undefined
    : commitInitialProjectAndReport(appPath);

  console.log(
    chalk.bold(`🎉 Successfully cloned project "${name}" from "${clone}" 🎉\n`),
  );
  return { initialCommit };
}

/** The Vetra Labs release caller, with the pnpm the project uses. */
async function writeReleaseCaller(appPath: string, packageManager: string) {
  const pnpmVersion =
    packageManager === "pnpm" ? currentPnpmVersion() : undefined;
  await writeVetraLabsReleaseCaller(
    appPath,
    pnpmVersion ? { pnpmVersion } : {},
  );
}
