import { debugArgs } from "@powerhousedao/shared/clis/args";
import { ALL_POWERHOUSE_DEPENDENCIES } from "@powerhousedao/shared/constants";
import {
  boolean,
  command,
  flag,
  oneOf,
  option,
  optional,
  positional,
  run,
  string,
} from "cmd-ts";

export const use = command({
  name: "use",
  description: "Specify the release version of Powerhouse dependencies to use.",
  args: {
    tagPositional: positional({
      type: optional(oneOf(["latest", "staging", "dev", "rc", "next"])),
      displayName: "tag",
      description: `Specify the release tag to use for your project. Can be one of: "latest", "staging", "dev", "rc", or "next".`,
    }),
    tagOption: option({
      type: optional(oneOf(["latest", "staging", "dev", "rc", "next"])),
      long: "tag",
      short: "t",
      description: `Specify the release tag to use for your project. Can be one of: "latest", "staging", "dev", "rc", or "next".`,
    }),
    version: option({
      type: optional(string),
      long: "version",
      short: "v",
      description:
        "Specify the exact semver release version to use for your project.",
    }),
    skipInstall: flag({
      type: optional(boolean),
      long: "skip-install",
      short: "s",
      description: "Skip running `install` with your package manager",
    }),
    ...debugArgs,
  },
  handler: async (args) => {
    const { tagPositional, tagOption, version, skipInstall, debug } = args;
    if (debug) {
      console.log({ args });
    }
    const tag = tagPositional ?? tagOption;
    const {
      handleMutuallyExclusiveOptions,
      logVersionUpdate,
      parsePackageVersion,
      runCmd,
      syncLinkedRouterTypes,
    } = await import("@powerhousedao/shared/clis");
    handleMutuallyExclusiveOptions({ tag, version }, "versioning strategy");

    if (!tag && !version) {
      throw new Error(
        "Please specify either a release tag or a version to use.",
      );
    }

    const [
      { default: chalk },
      { readPackage },
      { writePackage },
      { clean, valid },
    ] = await Promise.all([
      import("chalk"),
      import("read-pkg"),
      import("write-package"),
      import("semver"),
    ]);

    if (version && !valid(clean(version))) {
      throw new Error(`❌ Invalid version: ${chalk.bold(version)}`);
    }

    console.log(
      `▶️ Updating project to use ${chalk.bold(version ?? tag)}...\n`,
    );

    const packageJson = await readPackage({ normalize: false });

    if (packageJson.dependencies) {
      for (const [name, existingVersion] of Object.entries(
        packageJson.dependencies,
      )) {
        if (existingVersion && ALL_POWERHOUSE_DEPENDENCIES.includes(name)) {
          const newVersion = await parsePackageVersion({ name, tag, version });
          packageJson.dependencies[name] = newVersion;
          logVersionUpdate({
            name,
            version: existingVersion,
            newVersion,
          });
        }
      }
    }

    if (packageJson.devDependencies) {
      for (const [name, existingVersion] of Object.entries(
        packageJson.devDependencies,
      )) {
        if (existingVersion && ALL_POWERHOUSE_DEPENDENCIES.includes(name)) {
          const newVersion = await parsePackageVersion({ name, tag, version });
          packageJson.devDependencies[name] = newVersion;
          logVersionUpdate({
            name,
            version: existingVersion,
            newVersion,
          });
        }
      }
    }

    if (packageJson.optionalDependencies) {
      for (const [name, existingVersion] of Object.entries(
        packageJson.optionalDependencies,
      )) {
        if (existingVersion && ALL_POWERHOUSE_DEPENDENCIES.includes(name)) {
          const newVersion = await parsePackageVersion({ name, tag, version });
          packageJson.optionalDependencies[name] = newVersion;
          logVersionUpdate({
            name,
            version: existingVersion,
            newVersion,
          });
        }
      }
    }

    if (packageJson.peerDependencies) {
      for (const [name, existingVersion] of Object.entries(
        packageJson.peerDependencies,
      )) {
        if (existingVersion && ALL_POWERHOUSE_DEPENDENCIES.includes(name)) {
          const newVersion = await parsePackageVersion({ name, tag, version });
          packageJson.peerDependencies[name] = newVersion;
          logVersionUpdate({
            name,
            version: existingVersion,
            newVersion,
          });
        }
      }
    }

    await writePackage(packageJson);
    syncLinkedRouterTypes(process.cwd(), packageJson);

    console.log(
      chalk.green(
        `\n✅ Project updated to use ${chalk.bold(version ?? tag)}\n`,
      ),
    );

    if (!skipInstall) {
      const { detect } = await import("package-manager-detector/detect");
      const packageManager = await detect();
      if (!packageManager) {
        throw new Error(
          `❌ Failed to detect your package manager. Run install manually.`,
        );
      }
      console.log(
        `▶️ Installing updated dependencies with \`${packageManager.agent}\`\n`,
      );
      runCmd(`${packageManager.agent} install`);
    }

    process.exit(0);
  },
});

export async function runUse(args: string[]) {
  await run(use, args);
}
