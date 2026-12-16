import { debugArgs } from "@powerhousedao/shared/clis/args";
import { command, flag, oneOf, option, optional, string } from "cmd-ts";
import { skipInstallArgs } from "../utils/install-added-dependencies.js";

export const generateAgentCmd = command({
  name: "agent",
  description:
    "Generate an agent for the project's Cli: its factory agents/<name>.agent.ts, its profile, and once the Cli (cli/index.ts, agents/agent.ts) and the agent host (hosts/agent/host.js). `ph run agent` runs it.",
  args: {
    name: option({
      type: optional(string),
      long: "name",
      short: "n",
      description:
        "Create an agent with this name. Its kebab-case form is the agent id (^[a-z][a-z0-9-]*$) and the file name; an agent that exists is refused",
    }),
    role: option({
      type: oneOf(["main", "sub"]),
      long: "role",
      defaultValue: () => "main" as const,
      defaultValueIsSerializable: true,
      description:
        "main (default): the agent the Cli runs, with memory. sub: a sub-agent another agent delegates to, without memory or workspace of its own",
    }),
    parent: option({
      type: optional(string),
      long: "parent",
      description:
        "With --role sub: the main agent to add the sub-agent to, in the `agents` record of agents/<parent>.agent.ts",
    }),
    all: flag({
      long: "all",
      short: "a",
      description:
        "Re-sync agents/profiles.json and the manifest from the agents/*.agent.ts files; rewrites no agent file",
    }),
    ...skipInstallArgs,
    ...debugArgs,
  },
  handler: async (args) => {
    const { startGenerateAgent } =
      await import("../services/generate-agent.js");
    await startGenerateAgent(args, process.cwd());
    process.exit(0);
  },
});
