import { execFile } from "node:child_process";
import { promisify } from "node:util";

export async function previewKeyframes(
  endpoint: string,
  token: string,
): Promise<number> {
  const { stdout } = await promisify(execFile)("ph-cli", [
    "keyframes",
    "preview",
    "--url",
    endpoint,
    "--token",
    token,
    "--json",
  ]);
  const preview = JSON.parse(stdout);
  return preview.totals.removableRows;
}
