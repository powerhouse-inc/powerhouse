import { md } from "@tmpl/core";

/** The managed block of a project's AGENTS.md: a pointer to the docs
 * installed with ph-cli, which match the project's Powerhouse version. */
export const agentsTemplate = md`
# Powerhouse project

Before you write or change code, read the Powerhouse docs installed with this project, and follow them where other code or guidance in this repo differs. Start with \`node_modules/@powerhousedao/ph-cli/dist/docs/README.md\`, then read the pages it lists for your task.

Read that path directly with your file tool; searches skip \`node_modules\`. If the file isn't there, read the same path from the workspace root, or install dependencies.
`.raw;
