import { getConfig } from "@powerhousedao/shared/clis";
import { yellow } from "colorette";
import { join } from "node:path";
import { POWERHOUSE_CONFIG_FILE } from "../utils.js";

/** Brings the Powerhouse block of AGENTS.md in line with this ph-cli as a dev
 * command starts, unless `agentsMd.autoUpdate` is false. Never fails the
 * command. */
export async function refreshAgentsMd(projectDir: string): Promise<void> {
  try {
    const config = getConfig(join(projectDir, POWERHOUSE_CONFIG_FILE));
    if (config.agentsMd?.autoUpdate === false) return;
    const { refreshAgentsMdBlock } =
      await import("@powerhousedao/codegen/file-builders");
    if ((await refreshAgentsMdBlock(projectDir)) === "updated") {
      console.log(
        "Updated the Powerhouse block in AGENTS.md to match the installed ph-cli.",
      );
    }
  } catch (error) {
    console.warn(
      yellow(
        `Could not update the Powerhouse block in AGENTS.md: ${error instanceof Error ? error.message : String(error)}`,
      ),
    );
  }
}
