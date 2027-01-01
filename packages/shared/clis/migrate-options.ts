import { resolveCommand, type Agent } from "package-manager-detector";
import { lt, major, minor, prerelease, rcompare, valid } from "semver";

/** Dist-tags a prerelease version can name its channel by. */
export const PRERELEASE_TAGS: readonly string[] = [
  "dev",
  "staging",
  "rc",
  "next",
];

/** The first ph-cli release that takes each `ph migrate` option. An older
 * ph-cli refuses it with "Unknown arguments". The hints tell the user to
 * move the project first and then repeat these options, so an option that
 * changes the move itself needs a hint of its own, not a row here. */
export const migrateOptionsSince = {
  "--dry-run": "6.3.0-dev.1",
  "--subgraphs": "6.3.0-dev.1",
  "--subgraph": "6.3.0-dev.1",
  "--document-models": "6.3.0-dev.3",
  "--document-model": "6.3.0-dev.3",
  "--strict-resolvers": "6.3.0-dev.3",
  "--rename-conflicting-types": "6.3.0-dev.3",
  "--identity": "6.4.0-next.7",
  "--renown-url": "6.4.0-next.7",
  "--index-mappings": "6.4.0-next.20",
  "--expect-plan": "6.4.0-next.20",
  "--json": "6.4.0-next.20",
} as const;

export type MigrateOption = keyof typeof migrateOptionsSince;

function isMigrateOption(name: string): name is MigrateOption {
  return Object.hasOwn(migrateOptionsSince, name);
}

/** The options of `migrateOptionsSince` that `args` passes, once each. */
export function migrateOptionsIn(args: readonly string[]): MigrateOption[] {
  const names = args.map((arg) => arg.split("=")[0]);
  return [...new Set(names)].filter(isMigrateOption);
}

/** The options ph-cli `phCliVersion` does not take. An unparsable version
 * is treated as taking them all. */
export function unsupportedMigrateOptions(
  options: readonly MigrateOption[],
  phCliVersion: string,
): MigrateOption[] {
  if (!valid(phCliVersion)) return [];
  return options.filter((option) =>
    lt(phCliVersion, migrateOptionsSince[option]),
  );
}

/** The dist-tag `version` was published under: its prerelease tag, or
 * `latest` for a stable release. */
export function releaseChannel(version: string): string | undefined {
  if (!valid(version)) return undefined;
  const tag = prerelease(version)?.[0];
  if (tag === undefined) return "latest";
  return typeof tag === "string" && PRERELEASE_TAGS.includes(tag)
    ? tag
    : undefined;
}

function majorMinor(version: string) {
  return `${major(version)}.${minor(version)}`;
}

function joinOr(items: readonly string[]) {
  return items.length < 2
    ? items.join("")
    : `${items.slice(0, -1).join(", ")} or ${items.at(-1)}`;
}

/** "no --dry-run; it arrived in 6.3", and the release "6.3" */
function missingOptions(unsupported: readonly MigrateOption[]) {
  const release = majorMinor(
    unsupported.map((option) => migrateOptionsSince[option]).sort(rcompare)[0],
  );
  const pronoun = unsupported.length === 1 ? "it" : "they";
  return {
    release,
    text: `no ${joinOr(unsupported)}; ${pronoun} arrived in ${release}`,
  };
}

/** How `ph migrate` reaches the running CLI's channel, and its release.
 * `pinned` is the exact version to run: pnpm resolves a tag only once the
 * release has aged, so `@latest` can still install the previous release. */
function migrateTo(runningVersion: string, fallbackRelease: string) {
  const spec = releaseChannel(runningVersion) ?? "<version>";
  const running = valid(runningVersion);
  return {
    spec,
    pinned: running ?? spec,
    release: running ? majorMinor(running) : fallbackRelease,
    command: `ph migrate ${spec}`,
  };
}

const VALUE_OPTIONS = new Set([
  "--subgraph",
  "--document-model",
  "--renown-url",
  "--index-mappings",
  "--expect-plan",
]);

/** `args` without the version and `--force`, which the conversions refuse. */
function conversionArgs(args: readonly string[]): string[] {
  const kept: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--version" || arg === "-v") {
      i++;
      continue;
    }
    if (VALUE_OPTIONS.has(arg)) {
      kept.push(arg, ...args.slice(i + 1, i + 2));
      i++;
      continue;
    }
    const dropped =
      !arg.startsWith("-") ||
      /^(--version|-v)=/.test(arg) ||
      arg === "--force" ||
      arg === "-f";
    if (!dropped) kept.push(arg);
  }
  return kept;
}

export interface MigrateHintInput {
  /** The ph-cli version that lacks the options. */
  phCliVersion: string;
  /** The options it lacks, from `unsupportedMigrateOptions`. */
  unsupported: readonly MigrateOption[];
  /** The running CLI's version; its channel names where to migrate. */
  runningVersion: string;
}

/** Why `ph migrate <args>` stops in a project whose installed ph-cli lacks
 * some of the options, and what to run instead. */
export function projectMigrateHint({
  phCliVersion,
  unsupported,
  runningVersion,
  args,
  packageManager,
}: MigrateHintInput & {
  args: readonly string[];
  packageManager: Agent;
}): string {
  const missing = missingOptions(unsupported);
  const target = migrateTo(runningVersion, missing.release);
  const head = `This project's ph-cli is ${phCliVersion}, which has ${missing.text}.`;
  if (unsupported.length === 1 && unsupported[0] === "--dry-run") {
    // `yarn dlx` loads ph-cli through Plug'n'Play, where it fails to start.
    const runner = packageManager === "yarn@berry" ? "npm" : packageManager;
    const preview = resolveCommand(runner, "execute", [
      `@powerhousedao/ph-cli@${target.pinned}`,
      "migrate",
      target.spec,
      "--dry-run",
    ]);
    const previewCommand = preview
      ? `${preview.command} ${preview.args.join(" ")}`
      : `npx @powerhousedao/ph-cli@${target.pinned} migrate ${target.spec} --dry-run`;
    return [
      head,
      `To preview the move to ${target.release}, run: ${previewCommand}`,
      `To migrate: ${target.command}`,
    ].join("\n");
  }
  return [
    head,
    `Move the project to ${target.release} first, then run the same command again:`,
    `  ${target.command}`,
    `  ${["ph migrate", ...conversionArgs(args)].join(" ")}`,
  ].join("\n");
}

/** Why a migrate that would hand off to an older ph-cli stops. */
export function handOffMigrateHint({
  phCliVersion,
  unsupported,
  runningVersion,
}: MigrateHintInput): string {
  const missing = missingOptions(unsupported);
  const target = migrateTo(runningVersion, missing.release);
  return [
    `ph-cli ${phCliVersion} has ${missing.text}. Nothing was run.`,
    `To preview the move to ${target.release}, pass the version: migrate ${target.spec} --dry-run`,
  ].join("\n");
}

/** Said when the inferred tag resolves to the version the project is on,
 * older than the running CLI. */
export function sameVersionNotice({
  tag,
  version,
  runningVersion,
  migrating,
}: {
  tag: string;
  version: string;
  runningVersion: string;
  /** Whether migrate goes on to re-run that version's migrate. */
  migrating: boolean;
}): string {
  const head = `"${tag}" is ${version}, the version this project is already on`;
  if (!migrating) return `${head}.`;
  const target = migrateTo(runningVersion, majorMinor(runningVersion));
  return `${head}; this re-runs ${version}'s migrate and upgrades nothing. To move to ${target.release}: \`${target.command}\`.`;
}
