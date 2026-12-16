import {
  AGENT_FACTORY_SUFFIX,
  AGENTS_DIR,
  CLI_ENTRY,
} from "@powerhousedao/shared/clis";
import { camelCase, kebabCase, pascalCase } from "change-case";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { readPackage } from "read-pkg";
import { type Project, type SourceFile, SyntaxKind } from "ts-morph";
import {
  ensureDirectoriesExist,
  formatFileText,
  formatJson,
  getOrCreateSourceFile,
  projectPath,
} from "utils";
import {
  type AgentProjectTemplateArgs,
  type AgentRole,
  type AgentTemplateArgs,
  agentAssemblyTemplate,
  agentCliTemplate,
  agentFactoryTemplate,
  agentHostTemplate,
  agentProfileEntry,
  agentProfileTemplate,
} from "../templates/code-first/agent.js";
import { createOrUpdateManifest, pruneManifestSection } from "./manifest.js";

/** The pattern an agent id must match: the Mastra id and the `prompts.agents`
 * key (the Agent document's rule). */
export const AGENT_ID_PATTERN = /^[a-z][a-z0-9-]*$/;

/** The host file `ph generate agent` writes once. */
export const AGENT_HOST_FILE = "hosts/agent/host.js";

/** The assembly file: the one agent loader a Cli has. */
const AGENT_ASSEMBLY_FILE = `${AGENTS_DIR}/agent.ts`;
const PROFILES_FILE = `${AGENTS_DIR}/profiles.json`;
const PROFILES_DIR = `${AGENTS_DIR}/agent-profiles`;

/** The stub's model, OpenRouter like every other host in the repo: a router id
 * whose provider's key the named variable holds. `PH_AGENT_MODEL` overrides it. */
const STUB_MODEL = {
  id: "openrouter/anthropic/claude-sonnet-4.6",
  apiKeyEnv: "OPENROUTER_API_KEY",
};

export type GenerateAgentArgs = {
  /** The agent's name; its kebab-case form is the id and the file name. */
  readonly name: string;
  /** Default main. A sub-agent gets no memory and no workspace of its own. */
  readonly role?: AgentRole;
  /** The main agent a sub-agent is added to, by name or id. */
  readonly parent?: string;
  readonly description?: string;
};

export type AgentNames = {
  kebabName: string;
  camelName: string;
  pascalName: string;
  agentId: string;
};

export type GeneratedAgent = {
  readonly names: AgentNames;
  /** Project-relative paths, forward slashes, in the order written. */
  readonly written: readonly string[];
  /** Write-once files that were already there and were left alone. */
  readonly kept: readonly string[];
};

export type AgentProfile = {
  name: string;
  sections: string[];
  skills?: string[];
  [key: string]: unknown;
};

/** The agent's names from the name given; refuses an id outside the pattern. */
export function agentNames(name: string): AgentNames {
  const trimmed = name.trim();
  const kebabName = kebabCase(trimmed);
  if (!AGENT_ID_PATTERN.test(kebabName)) {
    throw new Error(
      `"${trimmed}" does not give an agent id: its kebab-case form "${kebabName}" must match ${AGENT_ID_PATTERN} (lower-case letters, digits and hyphens, starting with a letter).`,
    );
  }
  return {
    kebabName,
    camelName: camelCase(trimmed),
    pascalName: pascalCase(trimmed),
    agentId: kebabName,
  };
}

const factoryFile = (kebabName: string) =>
  `${AGENTS_DIR}/${kebabName}${AGENT_FACTORY_SUFFIX}`;
const profileFile = (kebabName: string) => `${PROFILES_DIR}/${kebabName}.md`;

/** The Cli's name: the package name without its scope. */
export function cliNameOf(packageName: string): string {
  return packageName.replace(/^@[^/]+\//, "");
}

async function projectIdentity(
  projectDir: string,
): Promise<AgentProjectTemplateArgs> {
  let packageName = "";
  try {
    packageName =
      (await readPackage({ cwd: projectDir, normalize: false })).name ?? "";
  } catch {
    // no package.json: named after the directory below
  }
  if (packageName === "") packageName = kebabCase(path.basename(projectDir));
  return { packageName, cliName: cliNameOf(packageName) };
}

/** The template args the stub fills with defaults. */
export function stubAgentArgs(
  names: AgentNames,
  v: { role: AgentRole; description?: string; packageName: string },
): AgentTemplateArgs {
  const main = v.role === "main";
  const name = names.pascalName.replace(/(?<=[a-z0-9])(?=[A-Z])/g, " ");
  return {
    ...names,
    name,
    description:
      v.description ??
      (main
        ? `The ${v.packageName} agent.`
        : `A sub-agent of ${v.packageName}: say what it does, so the main agent knows when to delegate to it.`),
    role: v.role,
    model: STUB_MODEL,
    sections: [`${names.kebabName}.md`],
    skills: [],
    toolPatterns: undefined,
    subAgents: [],
    memory: { enabled: main },
    workspace: false,
    maxSteps: undefined,
  };
}

function readProfiles(profilesPath: string): AgentProfile[] {
  if (!existsSync(profilesPath)) return [];
  const parsed: unknown = JSON.parse(readFileSync(profilesPath, "utf8"));
  if (!Array.isArray(parsed)) {
    throw new Error(
      `${PROFILES_FILE} must hold a list of profiles ([{ "name", "sections", "skills" }]).`,
    );
  }
  return parsed as AgentProfile[];
}

async function writeProfiles(profilesPath: string, profiles: AgentProfile[]) {
  mkdirSync(path.dirname(profilesPath), { recursive: true });
  writeFileSync(profilesPath, await formatJson("profiles.json", profiles));
}

/** Adds the agent's profile to agents/profiles.json; one of the same name is
 * kept as it is (the list is the user's and the spec generator's). */
async function mergeProfile(
  projectDir: string,
  entry: AgentProfile,
): Promise<boolean> {
  const profilesPath = path.join(projectDir, PROFILES_FILE);
  const profiles = readProfiles(profilesPath);
  if (profiles.some((profile) => profile.name === entry.name)) return false;
  await writeProfiles(profilesPath, [...profiles, entry]);
  return true;
}

/** Formats an agent source file as text. Not `formatSourceFileWithPrettier`:
 * its `organizeImports` runs the language service, which resolves the file's
 * imports and so loads the Mastra framework's whole type graph from the
 * project's node_modules (gigabytes, minutes). The templates write their
 * imports in order; the parent edit appends its one import. */
async function formatAgentSource(sourceFile: SourceFile) {
  sourceFile.replaceWithText(
    await formatFileText(sourceFile.getBaseName(), sourceFile.getFullText()),
  );
}

/** Writes a file into the ts-morph project once; false when it was there. */
async function writeOnce(
  project: Project,
  filePath: string,
  contents: string,
): Promise<boolean> {
  const { alreadyExists, sourceFile } = getOrCreateSourceFile(
    project,
    filePath,
  );
  if (alreadyExists) return false;
  sourceFile.replaceWithText(contents);
  await formatAgentSource(sourceFile);
  return true;
}

/** Writes a text file (not a source file) once; false when it was there. */
function writeTextOnce(filePath: string, contents: string): boolean {
  if (existsSync(filePath)) return false;
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, contents.replace(/^\n+/, ""));
  return true;
}

/** The object literal `new Agent({ ... })` takes, in an agent factory. */
function agentConfigLiteral(sourceFile: SourceFile) {
  return sourceFile
    .getDescendantsOfKind(SyntaxKind.NewExpression)
    .find((expression) => expression.getExpression().getText() === "Agent")
    ?.getArguments()
    .at(0)
    ?.asKind(SyntaxKind.ObjectLiteralExpression);
}

function stringProperty(
  literal: ReturnType<typeof agentConfigLiteral>,
  name: string,
): string | undefined {
  return literal
    ?.getProperty(name)
    ?.asKind(SyntaxKind.PropertyAssignment)
    ?.getInitializerIfKind(SyntaxKind.StringLiteral)
    ?.getLiteralValue();
}

export type AgentMetadata = {
  /** The factory file's project-relative path, forward slashes. */
  readonly file: string;
  readonly kebabName: string;
  readonly id: string;
  readonly name: string;
};

/** What an agent factory says about its agent: the `id` and `name` of its
 * `new Agent({ ... })`; the file name stands in for either it does not say. */
export function getAgentMetadata(
  project: Project,
  factoryPath: string,
): AgentMetadata {
  const absolute = projectPath(project, factoryPath);
  const kebabName = path
    .basename(absolute)
    .slice(0, -AGENT_FACTORY_SUFFIX.length);
  const sourceFile =
    project.getSourceFile(absolute) ?? project.addSourceFileAtPath(absolute);
  const literal = agentConfigLiteral(sourceFile);
  const id = stringProperty(literal, "id") ?? kebabName;
  return {
    file: factoryFile(kebabName),
    kebabName,
    id,
    name: stringProperty(literal, "name") ?? id,
  };
}

/** The agent factories on disk (`agents/*.agent.ts`), by kebab name. */
export function getAgentFactoryNames(project: Project): string[] {
  const agentsDir = projectPath(project, AGENTS_DIR);
  if (!existsSync(agentsDir)) return [];
  return readdirSync(agentsDir, { withFileTypes: true })
    .filter(
      (entry) => entry.isFile() && entry.name.endsWith(AGENT_FACTORY_SUFFIX),
    )
    .map((entry) => entry.name.slice(0, -AGENT_FACTORY_SUFFIX.length))
    .sort();
}

/** The parent's `agents: { ... }` record, located before anything is written
 * so a parent without one refuses the whole run with what to paste. */
function parentRecord(
  project: Project,
  parent: string,
  sub: AgentNames,
): {
  sourceFile: SourceFile;
  record: NonNullable<ReturnType<typeof agentConfigLiteral>>;
} {
  const parentNames = agentNames(parent);
  const file = factoryFile(parentNames.kebabName);
  const absolute = projectPath(project, file);
  if (!existsSync(absolute)) {
    throw new Error(
      `No agent "${parentNames.agentId}" to add the sub-agent to: ${file} does not exist.`,
    );
  }
  const sourceFile =
    project.getSourceFile(absolute) ?? project.addSourceFileAtPath(absolute);
  const record = agentConfigLiteral(sourceFile)
    ?.getProperty("agents")
    ?.asKind(SyntaxKind.PropertyAssignment)
    ?.getInitializerIfKind(SyntaxKind.ObjectLiteralExpression);
  if (!record) {
    // A factory we cannot find the record in is the user's: say what to
    // paste rather than guess, which is how a hand-written file gets clobbered.
    throw new Error(
      `${file} has no \`agents: { ... }\` record in its \`new Agent({ ... })\` to add the sub-agent to. Add it by hand:\n` +
        `  import { create${sub.pascalName}Agent } from "./${sub.kebabName}.agent.js";\n` +
        `  agents: { "${sub.agentId}": await create${sub.pascalName}Agent(ctx, m) },`,
    );
  }
  return { sourceFile, record };
}

/**
 * Writes the stub of one agent: the write-once files around it (`cli/index.ts`,
 * `agents/agent.ts`, `hosts/agent/host.js`, the profile markdown), its factory
 * `agents/<kebab>.agent.ts` (refused when it exists), its entry in
 * `agents/profiles.json` and in the manifest's `agents`, and, for a sub-agent
 * with `--parent`, the record in the parent's factory. Source files land in
 * the ts-morph project; the caller saves it.
 */
export async function generateAgent(
  args: GenerateAgentArgs,
  project: Project,
): Promise<GeneratedAgent> {
  const names = agentNames(args.name);
  const role = args.role ?? "main";
  if (args.parent !== undefined && role !== "sub") {
    throw new Error(
      "--parent names the main agent a SUB-agent is added to: pass --role sub with it.",
    );
  }
  const projectDir = projectPath(project, ".");
  const factory = factoryFile(names.kebabName);
  if (existsSync(path.join(projectDir, factory))) {
    throw new Error(
      `${factory} exists: an agent is written once. Edit it, or pick another name.`,
    );
  }
  const profiles = readProfiles(path.join(projectDir, PROFILES_FILE));
  if (profiles.some((profile) => profile.name === names.agentId)) {
    throw new Error(
      `${PROFILES_FILE} already has a profile named "${names.agentId}". Pick another name, or remove that entry.`,
    );
  }
  // Everything that can refuse, before anything is written.
  const parent =
    args.parent === undefined
      ? undefined
      : parentRecord(project, args.parent, names);

  const identity = await projectIdentity(projectDir);
  const v = {
    ...stubAgentArgs(names, {
      role,
      description: args.description,
      packageName: identity.packageName,
    }),
    ...identity,
  };
  const written: string[] = [];
  const kept: string[] = [];
  const once = async (file: string, contents: string) => {
    ((await writeOnce(project, path.join(projectDir, file), contents))
      ? written
      : kept
    ).push(file);
  };

  await ensureDirectoriesExist(
    project,
    path.join(projectDir, AGENTS_DIR),
    path.join(projectDir, PROFILES_DIR),
  );
  if (role === "main") {
    // The Cli and its one agent loader are the main agent's; a sub-agent
    // generated first leaves them to the main agent that follows.
    await once(CLI_ENTRY, agentCliTemplate(identity));
    await once(AGENT_ASSEMBLY_FILE, agentAssemblyTemplate(v));
  }
  await once(factory, agentFactoryTemplate(v));
  const profile = profileFile(names.kebabName);
  (writeTextOnce(path.join(projectDir, profile), agentProfileTemplate(v))
    ? written
    : kept
  ).push(profile);
  // A JavaScript host file: formatted and written as text, outside the
  // TypeScript project.
  (writeTextOnce(
    path.join(projectDir, AGENT_HOST_FILE),
    await formatFileText("host.js", agentHostTemplate(identity)),
  )
    ? written
    : kept
  ).push(AGENT_HOST_FILE);

  await mergeProfile(projectDir, agentProfileEntry(v));
  written.push(PROFILES_FILE);
  await createOrUpdateManifest(
    { agents: [{ id: names.agentId, name: v.name }] },
    projectDir,
  );
  written.push("powerhouse.manifest.json");

  if (parent) {
    const subFactory = `create${names.pascalName}Agent`;
    const has = parent.record
      .getProperties()
      .some((property) => property.getText().includes(`${subFactory}(`));
    if (!has) {
      parent.record.addPropertyAssignment({
        name: JSON.stringify(names.agentId),
        initializer: `await ${subFactory}(ctx, m)`,
      });
      parent.sourceFile.addImportDeclaration({
        namedImports: [subFactory],
        moduleSpecifier: `./${names.kebabName}.agent.js`,
      });
      await formatAgentSource(parent.sourceFile);
      written.push(
        path
          .relative(projectDir, parent.sourceFile.getFilePath())
          .replaceAll("\\", "/"),
      );
    }
  }
  return { names, written, kept };
}

/**
 * Re-syncs `agents/profiles.json` and the manifest's `agents` from the
 * factories in agents/ (`--all`): a profile and a stub instruction for each
 * agent that has none, and the manifest pruned to the agents on disk. User
 * files are never rewritten.
 */
export async function generateAllAgents(
  project: Project,
): Promise<AgentMetadata[]> {
  const projectDir = projectPath(project, ".");
  const agents = getAgentFactoryNames(project).map((kebabName) =>
    getAgentMetadata(project, factoryFile(kebabName)),
  );
  if (agents.length === 0) return agents;
  const identity = await projectIdentity(projectDir);
  for (const agent of agents) {
    const names = {
      kebabName: agent.kebabName,
      camelName: camelCase(agent.kebabName),
      pascalName: pascalCase(agent.kebabName),
      agentId: agent.id,
    };
    const v = {
      ...stubAgentArgs(names, {
        role: "main",
        packageName: identity.packageName,
      }),
      ...identity,
      name: agent.name,
    };
    // A stub instruction only for an agent that had no profile entry: an
    // entry the user wrote names its own sections.
    if (await mergeProfile(projectDir, agentProfileEntry(v))) {
      writeTextOnce(
        path.join(projectDir, profileFile(agent.kebabName)),
        agentProfileTemplate(v),
      );
    }
  }
  await createOrUpdateManifest(
    { agents: agents.map(({ id, name }) => ({ id, name })) },
    projectDir,
  );
  await pruneManifestSection(
    projectDir,
    "agents",
    agents.map((agent) => agent.id),
  );
  return agents;
}
