import { defineCli } from "@powerhousedao/clint";
import { createMastraHelpers } from "@powerhousedao/clint/mastra";
import { fileURLToPath } from "node:url";
import { localAgent } from "../agents/local-agent.js";
import profiles from "../agents/profiles.json" with { type: "json" };

export const cli = defineCli({
  name: "handoff",
  version: "1.0.0",
  description: "Prepare the next shift's project handoff.",
  commands: [],
  prompts: {
    artifacts: [fileURLToPath(new URL("../../skills/skills", import.meta.url))],
    agents: Object.fromEntries(
      profiles.map((p) => [p.name, { ...p, skills: [] }]),
    ),
  },
});

cli.configureAgent((ctx) => {
  const { getAgentInstructions } = createMastraHelpers(ctx);
  const milestones = localAgent(
    "milestones",
    getAgentInstructions("milestones"),
  );
  const instructions = getAgentInstructions("handoff");
  const agent = localAgent("handoff", instructions, { milestones });
  return Promise.resolve(agent);
});
