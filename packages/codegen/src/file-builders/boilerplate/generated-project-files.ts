import { assertUnlinkedProjectFile } from "@powerhousedao/shared/clis/real-paths";
import {
  LEGACY_DEV_HOST,
  packageScripts,
  projectFiles,
  writeFileEnsuringDir,
} from "@powerhousedao/shared/clis";
import {
  MODEL_PACKAGE_ENTRIES,
  hasCodegenBanner,
} from "@powerhousedao/shared/clis/definition-sources";
import { packageIndexReexports } from "../document-model/package-index-exports.js";
import { deriveProjectPorts } from "@powerhousedao/shared/clis/project-ports";
import {
  buildBoilerplatePackageJson,
  createOrUpdateManifest,
} from "file-builders";
import { loadJsonFile } from "load-json-file";
import { basename, join } from "path";
import { projectPathDefaults } from "../../utils/project-paths.js";
import { isDeepStrictEqual } from "util";
import { writeHostsTypesDts } from "../../codegen/generate-hosts.js";
import {
  hostsTsconfigTemplate,
  withHostsTscScript,
} from "../hosts/host-typing-files.js";
import { writeJsonFile } from "write-json-file";
import {
  buildHostsTemplates,
  type HostsTemplateOptions,
  buildPowerhouseConfigTemplate,
  claudeSettingsLocalTemplate,
  claudeSettingsTemplate,
  connectEntrypointTemplate,
  cursorCliTemplate,
  cursorMcpTemplate,
  cursorReactorMcpServer,
  dockerfileTemplate,
  documentModelsIndexTemplate,
  documentModelsTemplate,
  editorsIndexTemplate,
  editorsTemplate,
  factoryBuildersTemplate,
  geminiReactorMcpServer,
  geminiSettingsTemplate,
  hostStyleTemplate,
  indexHtmlTemplate,
  indexTsTemplate,
  licenseTemplate,
  mainTsxTemplate,
  mcpTemplate,
  nginxConfTemplate,
  npmrcTemplate,
  obsoleteClaudeSettingsLocalRules,
  oxfmtConfigTemplate,
  oxlintConfigTemplate,
  pnpmWorkspaceTemplate,
  processorsFactoryTemplate,
  processorsIndexTemplate,
  reactorTsTemplate,
  reactorMcpServer,
  readmeTemplate,
  subgraphsIndexTemplate,
  switchboardEntrypointTemplate,
  syncAndPublishWorkflowTemplate,
  vetraLabsReleaseWorkflowTemplate,
  tsConfigTemplate,
  upgradeManifestsTemplate,
  vitestConfigTemplate,
} from "templates";
import {
  HOST_STYLESHEET,
  localPackageNames,
} from "@powerhousedao/shared/clis/package-style";
import { formatFileText, formatJson, formatSafe } from "utils";
import {
  connectThemeMessages,
  migratedStyle,
  moveConnectTheme,
  readStyle,
} from "./migrate-style.js";
import {
  type AgentFileAction,
  type AgentFileResult,
  writeAgentInstructionFiles,
} from "./agent-files.js";
import {
  type JsonObject,
  type MergedJsonArray,
  mergedJsonSettings,
  mergedVitestConfig,
  readIfExists,
  withTemplateEntries,
} from "./merge-project-config.js";

const TEMPLATES_URL =
  "https://github.com/powerhouse-inc/powerhouse/blob/main/packages/codegen/src/templates/boilerplate";

const textLines = (text: string) =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");

/* The one line a file migrate leaves alone gets, when the template moved on */
function reportKeptFile(
  name: string,
  existing: string,
  contents: string,
  templateFile: string,
) {
  const own = new Set(textLines(existing));
  const lacking = textLines(contents).filter((line) => !own.has(line)).length;
  if (lacking === 0) return;
  console.log(
    `  kept ${name}: the current template has ${lacking} ${lacking === 1 ? "line" : "lines"} it lacks (${TEMPLATES_URL}/${templateFile})`,
  );
}

/** Writes a root file the project lacks. One it has is the project's: it
 * stays as it is, with a line when the current template differs. */
async function seedProjectFile(
  projectDir: string,
  name: string,
  contents: string,
  templateFile: string,
) {
  const filePath = join(projectDir, name);
  const existing = readIfExists(filePath);
  if (existing === undefined) {
    await writeFileEnsuringDir(filePath, contents);
    return;
  }
  reportKeptFile(name, existing, contents, templateFile);
}

const ownedPaths = [
  "main.tsx",
  ...MODEL_PACKAGE_ENTRIES.map(([path]) => path),
] as const;
type OwnedPath = (typeof ownedPaths)[number];

/** An authored copy stays untouched, even when linked. Missing files may
 * still have a linked parent, so check them before migration writes anything. */
function authoredCopy(projectDir: string, name: OwnedPath) {
  const contents = readIfExists(join(projectDir, name));
  if (contents !== undefined && !hasCodegenBanner(contents)) return contents;
  assertUnlinkedProjectFile(projectDir, name);
}

export function assertGeneratedProjectEntriesWritable(projectDir: string) {
  for (const name of ownedPaths) authoredCopy(projectDir, name);
}

/** Writes a file codegen owns. A copy without the "auto-generated" banner was
 * taken over by the project and stays as it is. */
async function writeCodegenOwnedFile(
  projectDir: string,
  name: OwnedPath,
  contents: string,
  templateFile: string,
) {
  const existing = authoredCopy(projectDir, name);
  if (existing === undefined) {
    await writeFileEnsuringDir(join(projectDir, name), contents);
    return;
  }
  reportKeptFile(name, existing, contents, templateFile);
}

/** Writes a JSON config file the project lacks; one it has gains the keys and
 * listed array entries it lacks, and keeps its own values. */
async function writeMergedJsonConfig(
  projectDir: string,
  name: string,
  template: string,
  arrays: readonly MergedJsonArray[],
) {
  const filePath = join(projectDir, name);
  const existing = readIfExists(filePath);
  const defaults =
    name === "tsconfig.json" && existing
      ? projectPathDefaults(filePath, template, existing)
      : undefined;
  const seeded = defaults
    ? withTemplateEntries(name, defaults, existing)
    : undefined;
  const merged =
    withTemplateEntries(name, template, seeded ?? existing, arrays) ?? seeded;
  if (merged === undefined) return;
  await writeFileEnsuringDir(filePath, await formatSafe(merged, "json"));
}

export async function writeGeneratedProjectRootFiles(projectDir: string) {
  await writeMergedJsonConfig(projectDir, "tsconfig.json", tsConfigTemplate, [
    { keyPath: ["include"] },
    // .ph left the excludes so .ph/connect-routes.gen.ts is checked.
    { keyPath: ["exclude"], dropped: [".ph"] },
  ]);
  await seedProjectFile(
    projectDir,
    "index.html",
    await formatSafe(indexHtmlTemplate, "html"),
    "index.html.ts",
  );
  await writeCodegenOwnedFile(
    projectDir,
    "main.tsx",
    await formatSafe(mainTsxTemplate, "tsx"),
    "main.tsx.ts",
  );
  await writeMergedJsonConfig(
    projectDir,
    ".oxlintrc.json",
    oxlintConfigTemplate,
    [{ keyPath: ["ignorePatterns"] }],
  );
  await writeMergedJsonConfig(
    projectDir,
    ".oxfmtrc.json",
    oxfmtConfigTemplate,
    [{ keyPath: ["ignorePatterns"] }],
  );
  const [rootIndexes, reactorIndexes] = packageIndexReexports(projectDir);
  await writeCodegenOwnedFile(
    projectDir,
    "index.ts",
    await formatSafe(indexTsTemplate + rootIndexes),
    "index.ts",
  );
  await writeCodegenOwnedFile(
    projectDir,
    "reactor/index.ts",
    await formatSafe(reactorTsTemplate + reactorIndexes),
    "reactor.ts",
  );
  // An existing style.css keeps the project's rules; only Connect's imports
  // change, and Connect's theme moves to the host's stylesheet.
  const hostFile = join(projectDir, HOST_STYLESHEET);
  const theme = moveConnectTheme(
    migratedStyle(readStyle(projectDir), localPackageNames(projectDir)),
    projectFiles.read(hostFile),
  );
  await writeFileEnsuringDir(
    join(projectDir, "style.css"),
    await formatSafe(theme.style, "css"),
  );
  if (theme.host !== undefined) {
    await writeFileEnsuringDir(hostFile, await formatSafe(theme.host, "css"));
  } else {
    await seedUserOwnedFile(
      hostFile,
      await formatSafe(hostStyleTemplate, "css"),
    );
  }
  const { info, warnings } = connectThemeMessages(theme);
  for (const message of info) console.log(message);
  for (const message of warnings) console.warn(`⚠ ${message}`);
  const vitestConfigPath = join(projectDir, "vitest.config.ts");
  await writeFileEnsuringDir(
    vitestConfigPath,
    await formatSafe(
      mergedVitestConfig(vitestConfigTemplate, readIfExists(vitestConfigPath)),
    ),
  );
}

/** True when a file carries nothing beyond comments and whitespace — i.e. it
 * is still the bare "auto-generated" banner a module aggregate is seeded with,
 * before codegen (or a hand) added any export to it. */
function hasOnlyComments(filePath: string): boolean {
  const contents = projectFiles.read(filePath) ?? "";
  return (
    contents
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "")
      .trim() === ""
  );
}

/** Seeds a module aggregate file ("auto-generated and updated by codegen").
 *
 * These files accumulate content after scaffolding — the ts-morph generators
 * append module exports to them, and users occasionally add entries by hand.
 * Writing the pristine template over an existing one therefore destroys
 * registrations: `ph migrate` used to reset `subgraphs/index.ts` to the bare
 * banner, which silently unregistered every subgraph until (and unless) the
 * registration later in the migration happened to rediscover them, and
 * dropped hand-written entries outright. So the template is written only when
 * the file is missing or still contains nothing but the banner.
 */
async function seedModuleAggregateFile(filePath: string, contents: string) {
  if (projectFiles.exists(filePath) && !hasOnlyComments(filePath)) return;
  await writeFileEnsuringDir(filePath, contents);
}

export async function writeGeneratedDocumentModelsFiles(projectDir: string) {
  await seedModuleAggregateFile(
    join(projectDir, "document-models/document-models.ts"),
    await formatSafe(documentModelsTemplate),
  );
  await seedModuleAggregateFile(
    join(projectDir, "document-models/index.ts"),
    await formatSafe(documentModelsIndexTemplate),
  );
  await seedModuleAggregateFile(
    join(projectDir, "document-models/upgrade-manifests.ts"),
    await formatSafe(upgradeManifestsTemplate),
  );
}

export async function writeGeneratedEditorsFiles(projectDir: string) {
  await seedModuleAggregateFile(
    join(projectDir, "editors/editors.ts"),
    await formatSafe(editorsTemplate),
  );
  await seedModuleAggregateFile(
    join(projectDir, "editors/index.ts"),
    await formatSafe(editorsIndexTemplate),
  );
}

export async function writeGeneratedProcessorsFiles(projectDir: string) {
  // factory.ts and index.ts are static, fully codegen-owned templates: they
  // accumulate nothing, so overwriting refreshes them to the current shape.
  await writeFileEnsuringDir(
    join(projectDir, "processors/factory.ts"),
    await formatSafe(processorsFactoryTemplate),
  );
  await writeFileEnsuringDir(
    join(projectDir, "processors/index.ts"),
    await formatSafe(processorsIndexTemplate),
  );
  // connect.ts and switchboard.ts accumulate processor factory builders.
  await seedModuleAggregateFile(
    join(projectDir, "processors/connect.ts"),
    await formatSafe(factoryBuildersTemplate),
  );
  await seedModuleAggregateFile(
    join(projectDir, "processors/switchboard.ts"),
    await formatSafe(factoryBuildersTemplate),
  );
}

export async function writeGeneratedSubgraphsFiles(projectDir: string) {
  await seedModuleAggregateFile(
    join(projectDir, "subgraphs/index.ts"),
    await formatSafe(subgraphsIndexTemplate),
  );
}

export async function writeModuleFiles(projectDir = process.cwd()) {
  await writeGeneratedDocumentModelsFiles(projectDir);
  await writeGeneratedEditorsFiles(projectDir);
  await writeGeneratedProcessorsFiles(projectDir);
  await writeGeneratedSubgraphsFiles(projectDir);
}

/** Seeds an AI-assistant / editor config file only when it does not exist.
 *
 * Deliberately stricter than {@link seedModuleAggregateFile}: a module
 * aggregate's content is codegen-owned and a pristine one is detectably
 * banner-only, but an AI config is the user's the moment it exists — there is
 * no content that marks it "still ours". So no content sniffing: existence
 * alone preserves the file. `ph init` writes into a directory it just created
 * (createProject refuses an existing one), so on a fresh scaffold this seeds
 * every file; on `ph migrate` it writes only the ones the project lacks.
 */
async function seedUserOwnedFile(filePath: string, contents: string) {
  if (projectFiles.exists(filePath)) return;
  await writeFileEnsuringDir(
    filePath,
    await formatFileText(basename(filePath), contents),
  );
}

/** Hosts scaffold, written by every `ph init` and by `ph migrate` for a
 * project that has no hosts/ folder: the hosts/ folder plus the agents/ stub.
 * Every file is user-owned once created (preserve-on-migrate, same contract
 * as the AI config files). Host files reference powerhouse.config.json values
 * rather than copying them, so the scaffold adds no second value store. */
export async function writeGeneratedHostsFiles(
  projectDir: string,
  projectName: string,
  options: HostsTemplateOptions = {},
) {
  const templates = buildHostsTemplates(projectName, options);
  await seedUserOwnedFile(
    join(projectDir, "hosts/README.md"),
    templates.readme,
  );
  await seedUserOwnedFile(
    join(projectDir, "hosts/connect/host.js"),
    templates.connectHost,
  );
  await seedUserOwnedFile(
    join(projectDir, "hosts/switchboard/host.js"),
    templates.switchboardHost,
  );
  await seedUserOwnedFile(
    join(projectDir, "hosts/dev/host.js"),
    templates.devHost,
  );
  await seedUserOwnedFile(
    join(projectDir, "hosts/desktop/host.js"),
    templates.desktopHost,
  );
  await seedUserOwnedFile(
    join(projectDir, "hosts/assistant/host.js"),
    templates.assistantHost,
  );
  await seedUserOwnedFile(
    join(projectDir, "hosts/cli/host.js"),
    templates.cliHost,
  );
  await writeHostsTypingFiles(projectDir);
  await seedUserOwnedFile(
    join(projectDir, "agents/README.md"),
    templates.agentsReadme,
  );
  await seedUserOwnedFile(
    join(projectDir, "agents/profiles.json"),
    templates.agentsProfiles,
  );
  await seedUserOwnedFile(
    join(projectDir, "agents/agent-profiles/AgentBase.md"),
    templates.agentsBaseProfile,
  );
  await seedUserOwnedFile(
    join(
      projectDir,
      "agents/skills-tpl/getting-started/00.describe-the-project.md",
    ),
    templates.agentsExampleSkill,
  );
  await seedUserOwnedFile(
    join(projectDir, "agents/index.ts"),
    templates.agentsIndex,
  );
}

/** `tsc -p hosts` wiring: seeds hosts/tsconfig.json (user-owned), writes
 * hosts/types.d.ts + powerhouse.config.d.json.ts (codegen-owned; `ph
 * generate hosts` refreshes them) and appends `tsc -p hosts` to the
 * package.json `tsc` script. */
async function writeHostsTypingFiles(projectDir: string) {
  await seedUserOwnedFile(
    join(projectDir, "hosts/tsconfig.json"),
    hostsTsconfigTemplate,
  );
  await writeHostsTypesDts(projectDir);
  const pkgPath = join(projectDir, "package.json");
  const pkg = readPackageJson(pkgPath);
  if (!pkg) return;
  const scripts = (pkg.scripts ?? {}) as Record<string, string>;
  const tsc = withHostsTscScript(scripts.tsc);
  if (scripts.tsc === tsc) return;
  pkg.scripts = { ...scripts, tsc };
  await writeFileEnsuringDir(pkgPath, await formatJson("package.json", pkg));
}

/** The project's package.json as this run left it; undefined when there is
 * none. */
function readPackageJson(pkgPath: string): Record<string, unknown> | undefined {
  const text = projectFiles.read(pkgPath);
  if (text === undefined) return undefined;
  return JSON.parse(text.replace(/^\uFEFF/, "")) as Record<string, unknown>;
}

/** The agent guidance and settings files, and what was done to each. */
export async function writeAiConfigFiles(
  projectDir = process.cwd(),
): Promise<AgentFileResult[]> {
  const results = await writeAgentInstructionFiles(projectDir);
  // .mcp.json / .cursor/mcp.json: committed files that may hold hand-added
  // servers; migrateReactorMcpEntries rewrites only the reactor-mcp entry.
  await seedUserOwnedFile(
    join(projectDir, ".mcp.json"),
    mcpTemplate.trimStart(),
  );
  await seedUserOwnedFile(
    join(projectDir, ".cursor/mcp.json"),
    cursorMcpTemplate.trimStart(),
  );
  // Agent settings gain the keys migrate owns; the user's own keys stay.
  const { context } = JSON.parse(geminiSettingsTemplate) as JsonObject;
  const settings: [string, string, JsonObject?, JsonObject?][] = [
    [".claude/settings.json", claudeSettingsTemplate],
    [".cursor/cli.json", cursorCliTemplate],
    // Gemini's MCP servers stay the project's; migrate owns `context`.
    [".gemini/settings.json", geminiSettingsTemplate, { context }],
    // Claude Code appends the user's grants here; migrate only drops old rules.
    [
      ".claude/settings.local.json",
      claudeSettingsLocalTemplate,
      {},
      { permissions: obsoleteClaudeSettingsLocalRules },
    ],
  ];
  for (const [path, template, owned, obsolete] of settings) {
    const action = await writeJsonSettings(
      join(projectDir, path),
      template,
      owned,
      obsolete,
    );
    results.push({ path, action });
  }
  for (const migrated of await migrateReactorMcpEntries(projectDir)) {
    const known = results.find((result) => result.path === migrated.path);
    if (known) known.action = "updated";
    else results.push(migrated);
  }
  return results;
}

async function writeJsonSettings(
  filePath: string,
  template: string,
  owned = JSON.parse(template) as JsonObject,
  obsolete?: JsonObject,
): Promise<AgentFileAction> {
  const existing = readIfExists(filePath);
  const contents =
    existing === undefined
      ? template
      : mergedJsonSettings(filePath, existing, owned, obsolete);
  if (contents === undefined) return "left alone";
  await writeFileEnsuringDir(filePath, await formatSafe(contents, "json"));
  return existing === undefined ? "written" : "updated";
}

const LOCAL_MCP_URL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/mcp\/?$/;

const npxLauncher = ["--no", "ph-cli", "mcp"];
// The `ph mcp` entries written before the launcher ran through node: npx needs `cmd /c` on Windows.
const NPX_LAUNCHERS: Record<string, object> = {
  ".mcp.json": { type: "stdio", command: "npx", args: npxLauncher },
  ".cursor/mcp.json": {
    type: "stdio",
    command: "npx",
    args: [
      "--no",
      "--prefix",
      "${workspaceFolder}",
      "ph-cli",
      "mcp",
      "--project-dir",
      "${workspaceFolder}",
    ],
  },
  ".gemini/settings.json": { command: "npx", args: npxLauncher },
};

function isOldReactorMcpEntry(path: string, entry: Record<string, unknown>) {
  const url = entry.httpUrl ?? entry.url;
  if (typeof url === "string") return LOCAL_MCP_URL.test(url);
  return isDeepStrictEqual(entry, NPX_LAUNCHERS[path]);
}

/** Point an older project's `reactor-mcp` entries, a local URL or the npx
 * launcher, at `node --run mcp`, adding the `mcp` script it runs. */
export async function migrateReactorMcpEntries(
  projectDir: string,
): Promise<AgentFileResult[]> {
  const entries: [string, object][] = [
    [".mcp.json", reactorMcpServer],
    [".cursor/mcp.json", cursorReactorMcpServer],
    [".gemini/settings.json", geminiReactorMcpServer],
  ];
  const results: AgentFileResult[] = [];
  for (const [path, entry] of entries) {
    const existing = readIfExists(join(projectDir, path));
    if (existing === undefined) continue;
    let parsed: { mcpServers?: Record<string, Record<string, unknown>> };
    try {
      parsed = JSON.parse(existing) as typeof parsed;
    } catch {
      // Hand-broken JSON is the author's to fix.
      continue;
    }
    const servers = parsed.mcpServers;
    const current = servers?.["reactor-mcp"];
    if (!servers || !current || !isOldReactorMcpEntry(path, current)) {
      continue;
    }
    servers["reactor-mcp"] = { ...entry };
    await writeFileEnsuringDir(
      join(projectDir, path),
      await formatSafe(`${JSON.stringify(parsed, null, 2)}\n`, "json"),
    );
    results.push({ path, action: "updated" });
  }
  if (results.length > 0) await addMcpScript(projectDir);
  return results;
}

/** The `mcp` script `node --run mcp` runs; a project's own is kept. */
async function addMcpScript(projectDir: string) {
  const pkgPath = join(projectDir, "package.json");
  const pkg = readPackageJson(pkgPath);
  if (!pkg) return;
  const scripts = (pkg.scripts ?? {}) as Record<string, string>;
  if (scripts.mcp) return;
  pkg.scripts = { ...scripts, mcp: packageScripts.mcp };
  await writeFileEnsuringDir(pkgPath, await formatJson("package.json", pkg));
}

export async function writeProjectRootFiles(
  args: {
    name: string;
    tag?: string;
    version?: string;
    remoteDrive?: string;
    packageManager?: string;
    renownUrl?: string;
    /** The package registry, when not the default (`ph init --renown`). */
    packageRegistryUrl?: string;
    /** The did:key of the project's founding key (`ph init` mints it). */
    appDid?: string;
  },
  // Unused. Every write below is a relative path, so this function has always
  // written to `process.cwd()`; the parameter was only ever read by the
  // `applyProjectCustomizations` call that now runs in the caller. Kept in
  // position because this is exported API — dropping a positional parameter
  // would silently change the published signature.
  _projectDir = process.cwd(),
) {
  const {
    name,
    tag,
    version,
    remoteDrive,
    packageManager,
    renownUrl,
    packageRegistryUrl,
    appDid,
  } = args;
  await writeFileEnsuringDir("LICENSE", licenseTemplate);
  await writeFileEnsuringDir("README.md", readmeTemplate);
  await writeFileEnsuringDir(".npmrc", npmrcTemplate);
  if (packageManager === "pnpm") {
    await writeFileEnsuringDir("pnpm-workspace.yaml", pnpmWorkspaceTemplate);
  }
  const packageJson = await buildBoilerplatePackageJson({
    name,
    tag,
    version,
  });
  const powerhouseConfig = await buildPowerhouseConfigTemplate({
    name,
    tag,
    version,
    remoteDrive,
    ...(renownUrl ? { renownUrl } : {}),
    ...(packageRegistryUrl ? { packageRegistryUrl } : {}),
    ...(appDid ? { appDid } : {}),
  });
  await writeFileEnsuringDir("powerhouse.config.json", powerhouseConfig);
  await writeFileEnsuringDir("package.json", packageJson);
  // `applyProjectCustomizations` is deliberately NOT called here: it rewrites
  // `.mcp.json` / `.cursor/mcp.json`, which `writeAllGeneratedProjectFiles`
  // has not written yet. The caller runs it after both.
}

/**
 * Per-project customizations applied to a project directory — the parts
 * `ph init` derives from the project name. Shared by the fresh-scaffold path
 * ({@link writeProjectRootFiles}) and the `--template` clone path, so future
 * per-project customizations only need to be added here once.
 *
 * Assumes `package.json` already exists in `projectDir`.
 */
export async function applyProjectCustomizations(args: {
  name: string;
  projectDir: string;
  remoteDrive?: string;
}) {
  const { name, projectDir, remoteDrive } = args;
  // package.json: set the project name (deps and everything else preserved).
  const pkgPath = join(projectDir, "package.json");
  const pkg = (await loadJsonFile(pkgPath)) as Record<string, unknown>;
  pkg.name = name;
  await writeJsonFile(pkgPath, pkg, { indent: 2 });
  // powerhouse.manifest.json: set the project name.
  await createOrUpdateManifest({ name }, projectDir);
  // powerhouse.config.json: assign this project's dev-server ports, plus the
  // remote-drive field. Written here as well as in
  // buildPowerhouseConfigTemplate because the `--clone` path inherits the
  // *source* project's config, and its ports would otherwise collide with it.
  const ports = deriveProjectPorts(name);
  const configPath = join(projectDir, "powerhouse.config.json");
  const config = (await loadJsonFile(configPath)) as Record<string, unknown>;
  config.studio = { ...(config.studio as object), port: ports.studioPort };
  config.reactor = {
    ...(config.reactor as object),
    port: ports.switchboardPort,
  };
  // A cloned project that has hosts/vetra keeps a port of its own for it.
  if (
    projectFiles.exists(join(projectDir, "hosts", LEGACY_DEV_HOST, "host.js"))
  ) {
    config.vetra = {
      ...(config.vetra as object),
      connectPort: ports.vetraConnectPort,
    };
  }
  if (remoteDrive) {
    config.vetra = { ...(config.vetra as object), driveUrl: remoteDrive };
  }
  await writeJsonFile(configPath, config, { indent: 2 });
  // A cloned template may still point reactor-mcp at its own port.
  await migrateReactorMcpEntries(projectDir);
}

export async function writeCIFiles(projectDir = process.cwd()) {
  // The project's once written: a pipeline or image it adapted stays.
  await seedProjectFile(
    projectDir,
    ".github/workflows/sync-and-publish.yml",
    await formatFileText(
      "sync-and-publish.yml",
      syncAndPublishWorkflowTemplate,
    ),
    "github/sync-and-publish.yml.ts",
  );
  await seedProjectFile(
    projectDir,
    "Dockerfile",
    dockerfileTemplate,
    "docker/Dockerfile.ts",
  );
  await seedProjectFile(
    projectDir,
    "docker/nginx.conf",
    nginxConfTemplate,
    "docker/nginx.conf.ts",
  );
  await seedProjectFile(
    projectDir,
    "docker/connect-entrypoint.sh",
    connectEntrypointTemplate,
    "docker/connect-entrypoint.sh.ts",
  );
  await seedProjectFile(
    projectDir,
    "docker/switchboard-entrypoint.sh",
    switchboardEntrypointTemplate,
    "docker/switchboard-entrypoint.sh.ts",
  );
}

/** Writes the caller of Vetra Labs' shared release workflow, at `ph init`
 * only: `ph migrate` (writeAllGeneratedProjectFiles) brings it to no project
 * that was made without it. One the project has stays. */
export async function writeVetraLabsReleaseCaller(
  projectDir: string,
  options: { pnpmVersion?: string } = {},
) {
  await seedProjectFile(
    projectDir,
    ".github/workflows/vetra-labs-release.yml",
    vetraLabsReleaseWorkflowTemplate(options),
    "github/vetra-labs-release.yml.ts",
  );
}

/** Returns what was done to each agent file. */
export async function writeAllGeneratedProjectFiles(
  projectDir = process.cwd(),
): Promise<AgentFileResult[]> {
  await writeGeneratedProjectRootFiles(projectDir);
  await writeModuleFiles(projectDir);
  const agentFiles = await writeAiConfigFiles(projectDir);
  await writeCIFiles(projectDir);
  return agentFiles;
}
