#!/usr/bin/env node
import { getPowerhouseProjectInfo } from "@powerhousedao/shared/clis";
import { CALLER_CWD_ENV } from "@powerhousedao/shared/clis/command-names";
import {
  migrateOptionsIn,
  projectMigrateHint,
  unsupportedMigrateOptions,
} from "@powerhousedao/shared/clis/migrate-options";
import spawn from "cross-spawn";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { resolveCommand, type Agent } from "package-manager-detector";
import { getVersion } from "./get-version.js";

const PH_CLI_PACKAGE = "@powerhousedao/ph-cli";

// Auth/identity commands use the user's home folder (~/.ph/identities,
// ~/.npmrc), not a project, so they run outside a project via dlx when no
// ph-cli is installed.
const PROJECT_OPTIONAL_COMMANDS = new Set([
  "login",
  "logout",
  "whoami",
  "identity",
  "credentials",
  "token",
  "registry-login",
]);

function installedPhCliVersion(projectPath: string): string | undefined {
  try {
    const pkg = JSON.parse(
      readFileSync(
        join(projectPath, "node_modules", PH_CLI_PACKAGE, "package.json"),
        "utf8",
      ),
    ) as { version?: unknown };
    return typeof pkg.version === "string" ? pkg.version : undefined;
  } catch {
    return undefined;
  }
}

// A locally packed build can share a version with an older published CLI.
function installedMigrateOptions(projectPath: string): Set<string> | undefined {
  const file = join(
    projectPath,
    "node_modules",
    PH_CLI_PACKAGE,
    "COMMANDS.json",
  );
  try {
    const { commands } = JSON.parse(readFileSync(file, "utf8")) as {
      commands: {
        path: string;
        options: { name: string }[];
        flags: { name: string }[];
      }[];
    };
    const migrate = commands.find((command) => command.path === "migrate");
    if (!migrate) return undefined;
    return new Set(
      [...migrate.options, ...migrate.flags].map(({ name }) => name),
    );
  } catch {
    return undefined;
  }
}

/** The hint `ph migrate` stops with when the project's ph-cli predates
 * options in `args`. */
function migrateHintForProject(
  projectPath: string,
  args: readonly string[],
  packageManager: Agent,
): string | undefined {
  const options = migrateOptionsIn(args);
  if (options.length === 0 || args.includes("--help") || args.includes("-h")) {
    return undefined;
  }
  const phCliVersion = installedPhCliVersion(projectPath);
  if (!phCliVersion) return undefined;
  const advertised = installedMigrateOptions(projectPath);
  const unsupported = advertised
    ? options.filter((option) => !advertised.has(option))
    : unsupportedMigrateOptions(options, phCliVersion);
  if (unsupported.length === 0) return undefined;
  return projectMigrateHint({
    phCliVersion,
    unsupported,
    runningVersion: getVersion(),
    args,
    packageManager,
  });
}

export async function executePhCliCommand(phCliCommand: string) {
  const forwardedArgs = process.argv.slice(3);
  const { projectPath, packageManager } = await getPowerhouseProjectInfo(
    undefined,
    { silent: true },
  );

  if (!projectPath && !PROJECT_OPTIONAL_COMMANDS.has(phCliCommand)) {
    throw new Error(
      `No Powerhouse project directory found, cannot run \`ph ${phCliCommand}\`.\nTo create a local project, run \`ph init\`.\nTo create a global project, run \`ph setup-globals\`.`,
    );
  }

  if (projectPath && phCliCommand === "migrate") {
    const hint = migrateHintForProject(
      projectPath,
      forwardedArgs,
      packageManager,
    );
    if (hint) throw new Error(hint);
  }

  // In a project run the installed binary; otherwise dlx ph-cli pinned to this
  // ph-cmd version, falling back to `latest` when the version is unknown.
  const version = getVersion();
  const phCliTarget = projectPath
    ? "ph-cli"
    : `${PH_CLI_PACKAGE}@${version === "unknown" ? "latest" : version}`;
  const action = projectPath ? "execute-local" : "execute";

  const resolved = resolveCommand(packageManager, action, [
    phCliTarget,
    phCliCommand,
    ...forwardedArgs,
  ]);
  if (!resolved) {
    throw new Error(
      `Could not resolve a "${action}" command for package manager "${packageManager}" to run ph-cli. Supported package managers: npm, pnpm, yarn, bun.`,
    );
  }

  if (!projectPath) {
    const { injectPnpmAllowBuilds } =
      await import("@powerhousedao/shared/clis");
    injectPnpmAllowBuilds(packageManager, resolved);
  }

  const { command, args } = resolved;
  // pnpm exec can replace the CLI we just checked and write a lockfile during a preview.
  const useInstalledCli =
    projectPath &&
    command === "pnpm" &&
    (phCliCommand === "model" || phCliCommand === "migrate");
  // spawn (not a shell-joined string) so args with shell metacharacters — e.g.
  // `connect build --json '{"a":"b"}'` — survive intact. cross-spawn keeps that
  // guarantee on Windows too: `command` here is an npx/pnpm/yarn `.cmd` shim,
  // which node:child_process refuses to run without `shell: true` (spawn
  // EINVAL), and `shell: true` is exactly what would break those arguments.
  const result = spawn.sync(command, args, {
    stdio: "inherit",
    cwd: projectPath ?? process.cwd(),
    // Relative path arguments mean the caller's cwd, not the project root.
    env: {
      ...process.env,
      ...(useInstalledCli && { pnpm_config_verify_deps_before_run: "false" }),
      [CALLER_CWD_ENV]: process.env[CALLER_CWD_ENV] ?? process.cwd(),
    },
  });
  if (result.error) throw result.error;
  if (result.signal) {
    throw new Error(`${command} terminated by signal ${result.signal}`);
  }
  if (typeof result.status === "number" && result.status !== 0) {
    process.exit(result.status);
  }
}
