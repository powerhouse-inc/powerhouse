import { createProject } from "@powerhousedao/codegen";
import {
  detectPackageManager,
  handleMutuallyExclusiveOptions,
  parsePackageManager,
  parseTag,
} from "@powerhousedao/shared/clis";
import chalk from "chalk";
import { kebabCase } from "change-case";
import enquirer from "enquirer";
import { clean, valid } from "semver";
import type { InitArgs } from "../types.js";
import { setupRemoteDrive } from "../utils/validate-remote-drive.js";
import { packageRegistryForInit } from "./init-registry.js";
import { projectRenownForInit } from "./init-renown.js";
import path from "node:path";

/** `ph init` always writes hosts/; the option is accepted until it is removed. */
export const UNIFORM_RUNNERS_OPTION_WARNING =
  "⚠️  --uniform-runners is no longer needed: `ph init` always scaffolds hosts/. The option will be removed in a future release.";

export async function startInit(args: InitArgs) {
  const {
    namePositional,
    nameOption,
    packageManager,
    npm,
    pnpm,
    yarn,
    bun,
    tag,
    version,
    dev,
    staging,
    rc,
    next,
    remoteDrive,
    clone,
  } = args;

  let name = namePositional ?? nameOption;
  if (!name) {
    const { prompt } = enquirer;

    const result = await prompt<{ name: string }>([
      {
        type: "input",
        name: "name",
        message: "What is the project name?",
        required: true,
        result: (value) => kebabCase(value),
      },
    ]);
    name = result.name;
  }
  if (!name) {
    throw new Error("You must provide a name for your project.");
  }

  if (version !== undefined && !valid(clean(version))) {
    throw new Error(`Invalid version: ${version}`);
  }

  handleMutuallyExclusiveOptions(
    {
      tag,
      version,
      dev,
      staging,
      rc,
      next,
    },
    "versioning strategy",
  );

  handleMutuallyExclusiveOptions(
    {
      npm,
      pnpm,
      yarn,
      bun,
      packageManager,
    },
    "package manager",
  );

  let parsedPackageManager = parsePackageManager({
    npm,
    pnpm,
    yarn,
    bun,
    packageManager,
  });
  if (!parsedPackageManager) {
    // --clone needs an offline-capable install (see CLONE_RECIPES in codegen).
    const detected = detectPackageManager(
      clone ? { allowed: ["pnpm", "npm"] } : {},
    );
    parsedPackageManager = detected.pm;
    if (detected.source !== "fallback") {
      console.log(
        chalk.dim(
          `Using ${detected.pm} (detected). Pass --npm, --pnpm, --yarn or --bun to choose another.`,
        ),
      );
    }
  }

  const parsedTag = parseTag({
    tag,
    dev,
    staging,
    rc,
    next,
  });

  if (clone && (tag || version || dev || staging || rc || next)) {
    console.log(
      chalk.yellow(
        "⚠️  --clone is set; --version/--tag/--dev/--staging/--rc/--next are ignored (the cloned project's dependency set is authoritative).",
      ),
    );
  }

  if (args.uniformRunners) {
    console.warn(chalk.yellow(UNIFORM_RUNNERS_OPTION_WARNING));
  }

  // Before anything is created: the Renown the project signs in at.
  const { renownUrl, notice } = projectRenownForInit({
    ...(args.renown ? { renown: args.renown } : {}),
    projectPath: path.resolve(process.cwd(), name),
  });
  if (notice) console.log(chalk.dim(notice));
  // The package registry of the install that Renown names, if it names one.
  const registry = await packageRegistryForInit(renownUrl);
  if (registry.notice) console.log(chalk.dim(registry.notice));

  try {
    if (remoteDrive) {
      console.log(chalk.blue("\n⏳ Setting up remote drive...\n"));
      await setupRemoteDrive(remoteDrive);
      console.log(chalk.green("\n✅ Remote drive set up."));
    }

    console.log(chalk.bold("\n🚀 Initializing a new project...\n"));
    const { initialCommit } = await createProject({
      ...args,
      name,
      packageManager: parsedPackageManager,
      tag: parsedTag,
      ...(renownUrl ? { renownUrl } : {}),
      ...(registry.packageRegistryUrl
        ? { packageRegistryUrl: registry.packageRegistryUrl }
        : {}),
    });

    if (remoteDrive) {
      console.log();
      console.log("To link your project to GitHub:");
      console.log();
      const steps = [
        "Create a new repository on GitHub",
        `cd ${name}`,
        ...(initialCommit?.committed
          ? []
          : ["git add . && git commit -m 'Initial commit'"]),
        "git remote add origin <your-github-url>",
        "git push -u origin main",
      ];
      steps.forEach((step, index) => console.log(`  ${index + 1}. ${step}`));
      console.log();
    }
  } catch (error) {
    console.error("\n❌ Failed to initialize project: \n");
    throw error;
  }
}
