#!/usr/bin/env node
import {
  initCliTelemetry,
  type TelemetryClient,
} from "@powerhousedao/shared/clis/telemetry";
import { assertNodeVersion } from "@powerhousedao/shared/clis/utils";
import { run, runSafely } from "cmd-ts";
import { phCliHelp } from "./commands/ph-cli-help.js";
import { phCli } from "./commands/ph-cli.js";
import { getVersion } from "./get-version.js";
import {
  isUnrecoverableDbError,
  printDbRecoveryHint,
} from "./utils/db-error-hint.js";
import { exitAfterOutput } from "./utils/exit-after-output.js";

let sentryClient: TelemetryClient | undefined = undefined;

// Commands whose second positional is itself a subcommand (vs. a project
// name / file path). Keeping this explicit avoids high-cardinality tag
// values like `subcommand:my-package` polluting Sentry.
const COMMANDS_WITH_SUBCOMMANDS = new Set([
  "connect",
  "host",
  "identity",
  "model",
]);

function detectPackageManager(): string | undefined {
  // npm, pnpm, yarn and bun all set npm_config_user_agent like
  // "pnpm/8.5.0 npm/? node/v20.11.1 darwin arm64". When the user invokes
  // `ph` directly (not via dlx/exec) it's typically unset — skip the tag
  // in that case rather than mislabel.
  const ua = process.env.npm_config_user_agent;
  if (!ua) return undefined;
  return ua.split(" ")[0]?.split("/")[0] || undefined;
}

/**
 * Model and managed migration commands reserve exit 1 for a reported refusal.
 * A parser error or a crash before reporting is exit 2.
 */
async function runCheckedCli(
  cli: Parameters<typeof runSafely>[0],
  args: string[],
): Promise<void> {
  try {
    const result = await runSafely(cli, args);
    if (result._tag === "error") {
      const { exitCode, message, into } = result.error.config;
      (into === "stdout" ? console.log : console.error)(message);
      process.exitCode = exitCode === 1 ? 2 : exitCode;
    }
  } catch (error) {
    await sentryClient?.captureCliError(error);
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  }
}

async function main() {
  assertNodeVersion();
  // Retired env switches: warns, or refuses to start, per the shared table.
  const { checkRetiredFlags } =
    await import("@powerhousedao/shared/clis/retired-flags");
  checkRetiredFlags();
  // Env switches that still work and go in the next release: warns only.
  const { checkDeprecatedFlags } =
    await import("@powerhousedao/shared/clis/deprecations");
  checkDeprecatedFlags();
  // Initializes Sentry only if user consented (opt-out by default, asked
  // once on first interactive run). Respects PH_NO_TELEMETRY/DO_NOT_TRACK.
  sentryClient = await initCliTelemetry({
    cliName: "ph-cli",
    release: getVersion(),
  });
  let typed = process.argv.slice(2);
  // `ph vetra` opens Vetra Studio: `ph run <studio host>`, once the project
  // has the package (services/vetra-gateway.ts). Its help is the vetra
  // command's.
  if (
    typed[0] === "vetra" &&
    !typed.some((arg) => arg === "--help" || arg === "-h")
  ) {
    const { vetraGateway } = await import("./services/vetra-gateway.js");
    const gateway = await vetraGateway(typed.slice(1));
    // A new ph-cli ran it, after an install.
    if ("exitCode" in gateway) process.exit(gateway.exitCode);
    typed = gateway.args;
  }
  // `ph dev`, `ph connect` and `ph switchboard` run the hosts dev, connect
  // and switchboard: refused here in a project without the host, and for the
  // flags `ph run` lacks.
  const { sugarError } = await import("./utils/sugar-checks.js");
  const refused = await sugarError(typed, process.cwd());
  if (refused !== undefined) throw new Error(refused);
  // Host sugar: `ph <host-name> [verb]` → `ph run <host-name> [verb]` when the
  // first arg names a host in this project's hosts/ folder. Built-in commands
  // always win.
  const { applyRunSugar, forwardRunnerArgv } =
    await import("./utils/run-sugar.js");
  const { phCliCommands } = await import("./commands/ph-cli-commands.js");
  const sugar = applyRunSugar(
    typed,
    new Set(Object.keys(phCliCommands)),
    process.cwd(),
  );
  if (sugar.warning) console.warn(sugar.warning);
  // A runner's own arguments (`ph run dev --switchboard-port 4001`).
  const args = forwardRunnerArgv(sugar.args);
  const command = args[0];
  const subcommand =
    command &&
    COMMANDS_WITH_SUBCOMMANDS.has(command) &&
    args[1] &&
    !args[1].startsWith("-")
      ? args[1]
      : undefined;
  sentryClient?.attachInvocationContext({
    command,
    subcommand,
    pm: detectPackageManager(),
    argv: args,
    cwd: process.cwd(),
  });
  const hasNoArgs = args.length === 0;
  const isHelp = args.some((arg) => arg === "--help" || arg === "-h");
  const isTopLevelHelp = isHelp && args.length === 1;
  const showTopLevelHelp = hasNoArgs || isTopLevelHelp;
  const cli = showTopLevelHelp ? phCliHelp : phCli;
  const managedMigration =
    command === "migrate" &&
    args.some((arg) =>
      /^--(?:json|index-mappings|expect-plan)(?:=|$)/.test(arg),
    );
  if (managedMigration && !isHelp) {
    const missing = args.find((arg, index) => {
      const value =
        /^--(?:index-mappings|expect-plan|subgraph)(?:=(.*))?$/.exec(arg);
      if (!value) return false;
      const next = value.at(1) ?? args.at(index + 1);
      return !next?.trim() || next.startsWith("--");
    });
    if (missing) {
      console.error(`${missing.replace(/=$/, "")} requires a value.`);
      process.exitCode = 2;
      return;
    }
  }
  if (command === "model" || managedMigration) {
    // cmd-ts registers Connect's value-taking --json across all subcommands.
    // Disambiguate this flag before it consumes the next option as its value.
    const checked = args.map((arg, i) =>
      arg === "--json" && args[i + 1] !== "true" && args[i + 1] !== "false"
        ? "--json=true"
        : arg,
    );
    await runCheckedCli(cli, checked);
  } else {
    await run(cli, args);
  }
}

await main().catch(async (error) => {
  const isDebug = process.argv.slice(2).includes("--debug");
  // Report to Sentry (no-op when telemetry disabled) before exiting.
  await sentryClient?.captureCliError(error);
  if (isDebug) {
    throw error;
  }
  if (error instanceof Error) {
    console.error(error.message);
    if (isUnrecoverableDbError(error)) {
      printDbRecoveryHint(error);
    }
    return exitAfterOutput(1);
  } else {
    throw error;
  }
});
