import {
  detectFeatures,
  generateAgent,
  generateAllAgents,
  syncFeatureDependencies,
} from "@powerhousedao/codegen";
import { buildTsMorphProject } from "@powerhousedao/codegen/utils";
import type { GenerateAgentArgs } from "../types.js";
import { installAddedDependencies } from "../utils/install-added-dependencies.js";

export async function startGenerateAgent(
  args: GenerateAgentArgs,
  projectDir: string,
) {
  const { name, parent, all, debug } = args;
  // Narrowed here: cmd-ts's oneOf types the value as a string in some builds.
  const role = args.role === "sub" ? "sub" : "main";
  if (debug) {
    console.log({ args });
  }
  const project = buildTsMorphProject(projectDir);
  const report: string[] = [];
  if (all) {
    const agents = await generateAllAgents(project);
    if (agents.length === 0) {
      report.push("No agents found in agents/ (no *.agent.ts).");
    }
    for (const agent of agents) {
      report.push(`Synced agent "${agent.id}" from ${agent.file}`);
    }
  } else if (name) {
    const { names, written, kept } = await generateAgent(
      { name, role, parent },
      project,
    );
    report.push(
      `Generated ${role} agent "${names.agentId}":`,
      ...written.map((file) => `  wrote ${file}`),
      ...kept.map((file) => `  kept ${file}`),
    );
    if (role === "main") {
      report.push(
        "Build with `ph build`, then run it with `ph run agent` beside a running switchboard.",
      );
    }
  } else {
    console.log("Please specify one of `name` or `all`.");
    return;
  }
  await project.save();
  for (const line of report) {
    console.log(line);
  }
  const added = await syncFeatureDependencies(
    detectFeatures(projectDir),
    projectDir,
  );
  await installAddedDependencies(added, projectDir, args.skipInstall);
}
