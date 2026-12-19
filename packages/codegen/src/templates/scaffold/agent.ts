import {
  CLINT_PACKAGE,
  MASTRA_CORE_PACKAGE,
  MASTRA_MCP_PACKAGE,
} from "@powerhousedao/shared/clis";
import { js, md, ts } from "@tmpl/core";
import { pascalCase } from "change-case";

/**
 * The templates of one agent in a project, as `ph generate agent` stubs it
 * and as the spec-driven generator writes it from a `powerhouse/agent`
 * document. The args are a superset of the Agent document's state on
 * purpose, so the two writers never diverge: the stub fills them with
 * defaults, the generator from the document.
 */

export type AgentRole = "main" | "sub";

export type AgentTemplateArgs = {
  /** The kebab-case name: the file names (`<kebab>.agent.ts`, `<kebab>.md`). */
  readonly kebabName: string;
  readonly camelName: string;
  readonly pascalName: string;
  /** `^[a-z][a-z0-9-]*$`: the Mastra id and the `prompts.agents` key. */
  readonly agentId: string;
  /** The display name. */
  readonly name: string;
  /** What the agent is for; a sub-agent is delegated to by it. */
  readonly description: string;
  readonly role: AgentRole;
  /** The model: a router id (`<provider>/<model>`), or a model id with its
   * provider; `apiKeyEnv` names the variable that holds the provider's key.
   * Without it, Mastra's router reads the provider's key itself. */
  readonly model: {
    readonly id: string;
    readonly provider?: string | null;
    readonly apiKeyEnv?: string | null;
  };
  /** The profile section files under agents/agent-profiles/, in order. */
  readonly sections: readonly string[];
  /** The ids of the skills the agent may use (metadata today). */
  readonly skills: readonly string[];
  /** Globs over tool names; undefined is the role's default: every tool for
   * a main agent, none for a sub-agent. */
  readonly toolPatterns: readonly string[] | undefined;
  /** The sub-agents a main agent delegates to, by key (the tool `agent-<key>`). */
  readonly subAgents: readonly {
    readonly key: string;
    readonly kebabName: string;
  }[];
  readonly memory: {
    readonly enabled: boolean;
    readonly lastMessages?: number | null;
    readonly semanticRecall?: boolean | null;
    readonly workingMemory?: boolean | null;
  };
  /** Whether a main agent gets a workspace with file tools. */
  readonly workspace: boolean;
  /** The most tool steps one run may take; undefined is the framework default. */
  readonly maxSteps: number | undefined;
};

/** What the files around one agent need to know about the project. */
export type AgentProjectTemplateArgs = {
  /** The project's package name, such as `@acme/books`. */
  readonly packageName: string;
  /** The Cli's name: the package name without its scope. */
  readonly cliName: string;
};

/** The router id Mastra takes: `<provider>/<model>`. */
export function agentModelId(model: AgentTemplateArgs["model"]): string {
  const { id, provider } = model;
  if (provider && !id.startsWith(`${provider}/`)) return `${provider}/${id}`;
  return id;
}

const quote = (value: string) => JSON.stringify(value);

/** `cli/index.ts`: the package's `./cli` export, written once. */
export const agentCliTemplate = (v: AgentProjectTemplateArgs) =>
  ts`
/**
 * The ${v.packageName} Cli: the package's \`./cli\` export, which \`ph run
 * agent\` runs in the terminal and \`ph build\` builds from this file. Codegen
 * writes this file once and never regenerates it.
 */
import { type AgentProfileConfig, defineCli } from "${CLINT_PACKAGE}";
import { fileURLToPath } from "node:url";
import profiles from "../agents/profiles.json" with { type: "json" };
import pkg from "../package.json" with { type: "json" };

// agents/profiles.json is the one list of agent profiles, by agent id. \`ph run
// agent build\` compiles each into dist/skills/agent-profiles/<id>.md, which
// the agent factory's getAgentInstructions(<id>) reads.
const agents: Record<string, AgentProfileConfig> = {};
for (const profile of profiles) {
  agents[profile.name] = { skills: [], ...profile };
}

export const cli = defineCli({
  name: ${quote(v.cliName)},
  version: pkg.version,
  description: ${quote(`The ${v.packageName} agent.`)},
  commands: [],
  prompts: {
    // Absolute, from the built file (dist/node/cli/index.mjs): clint resolves
    // a relative artifact path against the process's cwd.
    artifacts: [fileURLToPath(new URL("../../skills/skills", import.meta.url))],
    agents,
  },
});

// Loaded on demand: a run that needs no agent loads no Mastra.
cli.configureAgent(async (ctx) =>
  (await import("../agents/agent.js")).createAgent(ctx),
);

export default cli;
`.raw;

function memoryOptions(memory: AgentTemplateArgs["memory"]): string {
  const entries = [
    memory.lastMessages != null && `lastMessages: ${memory.lastMessages}`,
    memory.semanticRecall != null && `semanticRecall: ${memory.semanticRecall}`,
    memory.workingMemory != null &&
      `workingMemory: { enabled: ${memory.workingMemory} }`,
  ].filter((entry): entry is string => typeof entry === "string");
  return entries.length === 0 ? "" : `{ ${entries.join(", ")} }`;
}

/** `agents/agent.ts`: assembles the main agent for the Cli, written once. */
export const agentAssemblyTemplate = (
  v: AgentTemplateArgs & AgentProjectTemplateArgs,
) => {
  const factory = `create${v.pascalName}Agent`;
  const options = [
    v.memory.enabled && "memory",
    v.workspace && "workspace",
  ].filter((option): option is string => typeof option === "string");
  const wrap = [
    v.maxSteps !== undefined && `maxSteps: ${v.maxSteps}`,
    `description: ${quote(v.description)}`,
  ].filter((entry): entry is string => typeof entry === "string");
  const setup = [
    v.memory.enabled &&
      `  // Memory between runs, in .ph/${v.cliName}/mastra/mastra.db.
  const memory = await m.createMemory(${memoryOptions(v.memory)});`,
    v.workspace &&
      `  // A workspace with file tools, rooted at the workdir.
  const workspace = await m.createWorkspace();`,
  ].filter((line): line is string => typeof line === "string");
  return ts`
/**
 * Assembles the ${v.packageName} agent for its Cli (cli/index.ts): the Mastra
 * helpers, the memory and the main agent from ./${v.kebabName}.agent.ts,
 * wrapped as the Cli's agent provider. Hand code lives here: memory options,
 * a workspace, logging, extra tools. Codegen writes this file once and never
 * regenerates it.
 */
import type { AgentProvider, AgentSetupContext } from "${CLINT_PACKAGE}";
import { createMastraHelpers } from "${CLINT_PACKAGE}/mastra";
import { ${factory} } from "./${v.kebabName}.agent.js";

export async function createAgent(
  ctx: AgentSetupContext,
): Promise<AgentProvider> {
  const m = createMastraHelpers(ctx);
${setup.join("\n")}
  const agent = await ${factory}(ctx, m${options.length === 0 ? "" : `, { ${options.join(", ")} }`});
  return m.wrapAgent(agent, { ${wrap.join(", ")} });
}
`.raw;
};

/** `agents/<kebab>.agent.ts`: the agent's factory, owned by the spec
 * generator once the agent has a document. */
export const agentFactoryTemplate = (v: AgentTemplateArgs) => {
  const factory = `create${v.pascalName}Agent`;
  const subAgents = v.subAgents.map((sub) => ({
    ...sub,
    factory: `create${pascalCase(sub.kebabName)}Agent`,
  }));
  const main = v.role === "main";
  const keyEnv = v.model.apiKeyEnv;
  const modelId = quote(agentModelId(v.model));
  const include =
    v.toolPatterns === undefined
      ? main
        ? ""
        : ", include: []"
      : `, include: ${JSON.stringify(v.toolPatterns)}`;
  return ts`
/**
 * The ${main ? "main agent" : "sub-agent"} "${v.agentId}" (${v.name}),
 * generated from the Agent document; edit it in Vetra Studio. Until the agent
 * has a document, this is the stub \`ph generate agent\` wrote.
 */
import { Agent${main ? ", type AgentConfig" : ""} } from "${MASTRA_CORE_PACKAGE}/agent";
import { MCPClient } from "${MASTRA_MCP_PACKAGE}";
import type { AgentSetupContext } from "${CLINT_PACKAGE}";
import { ${keyEnv ? "mastraModelConfig, " : ""}type MastraHelpers } from "${CLINT_PACKAGE}/mastra";
${subAgents
  .map((sub) => `import { ${sub.factory} } from "./${sub.kebabName}.agent.js";`)
  .join("\n")}

${
  main
    ? `export type ${v.pascalName}AgentOptions = {
  /** The memory the agent keeps between runs (\`m.createMemory()\`). */
  memory?: AgentConfig["memory"];
  /** A workspace with file tools (\`m.createWorkspace()\`). */
  workspace?: AgentConfig["workspace"];
};
`
    : ""
}
export async function ${factory}(
  ctx: AgentSetupContext,
  m: MastraHelpers,${main ? `\n  options: ${v.pascalName}AgentOptions = {},` : ""}
) {
  return new Agent({
    id: ${quote(v.agentId)},
    name: ${quote(v.name)},
    description: ${quote(v.description)},
    instructions: m.getAgentInstructions(${quote(v.agentId)}),
    // PH_AGENT_MODEL overrides the model id${keyEnv ? `; the key is read from ${keyEnv}` : ""}.
    model: ${
      keyEnv
        ? `mastraModelConfig(
      process.env.PH_AGENT_MODEL ?? ${modelId},
      process.env.${keyEnv},
    )`
        : `process.env.PH_AGENT_MODEL ?? ${modelId}`
    },
    // The Cli's commands and the MCP tools of its services${
      v.toolPatterns === undefined
        ? main
          ? ""
          : ": none for a sub-agent"
        : ", by pattern"
    }.
    tools: async () => m.getTools({ MCPClient${include} }),
    ${
      main
        ? `memory: options.memory,
    workspace: options.workspace,
    // The sub-agents it delegates to, by key (the tool \`agent-<key>\`).
    // \`ph generate agent --role sub --parent ${v.agentId}\` adds one.
    agents: {
      ${subAgents
        .map((sub) => `${quote(sub.key)}: await ${sub.factory}(ctx, m),`)
        .join("\n      ")}
    },`
        : ""
    }
  });
}
`.raw;
};

/** `agents/agent-profiles/<kebab>.md`: the agent's instructions, owned by
 * the spec generator once the agent has a document. */
export const agentProfileTemplate = (
  v: AgentTemplateArgs & AgentProjectTemplateArgs,
) =>
  md`
<!-- Generated from the Agent document; edit it in Vetra Studio. Until the
agent has a document, this stub is its instruction. -->

# ${v.name}

You are ${v.name}, ${
    v.role === "main"
      ? `the agent of ${v.packageName}`
      : `a sub-agent of ${v.packageName}`
  }.
Describe here what the agent does and how it works on this project's
documents.
`.raw;

/** `agents/profiles.json`'s entry for the agent. */
export const agentProfileEntry = (v: AgentTemplateArgs) => ({
  name: v.agentId,
  sections: [...v.sections],
  skills: [...v.skills],
});

/** `hosts/agent/host.js`: the host that runs the Cli, written once. */
export const agentHostTemplate = (v: AgentProjectTemplateArgs) =>
  js`
// @ts-check
// The agent host: \`ph run agent\` runs this package's Cli (cli/index.ts,
// built by \`ph build\` into dist/node/cli) in the terminal, with the
// project's RUNNING switchboard as its reactor: start one first (\`ph run
// switchboard\`, \`ph dev\`). \`ph run agent build\` compiles agents/ into
// dist/skills. Codegen writes this file once and never regenerates it.
export default /** @satisfies {PHHost} */ ({
  name: "agent",

  runner: {
    module: "${CLINT_PACKAGE}/cli-runner",
  },

  config: {
    // The package whose ./cli export the host runs: this project's own.
    package: ${quote(v.packageName)},
  },

  // A reactor host attached as a remote client to the running switchboard,
  // by the address of its powerhouse drive (after \`ph generate hosts\`:
  // switchboard.drives.powerhouse.url from ../switchboard/outputs.js). A
  // literal drive address (<switchboard>/d/<slug>) attaches elsewhere.
  reactor: {
    backends: {
      switchboard: {
        kind: "remote",
        remote: {
          url: { $output: { host: "switchboard", path: ["drives", "powerhouse", "url"] } },
        },
      },
    },
  },
});
`.raw;
