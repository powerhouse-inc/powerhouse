import { realpathSync } from "node:fs";
import { createRequire } from "node:module";

// Use the MCP client that ships with the installed CLI.
const fromCli = createRequire(
  realpathSync("node_modules/@powerhousedao/ph-cli/package.json"),
);
const { Client } = fromCli("@modelcontextprotocol/sdk/client/index.js");
const { StdioClientTransport } = fromCli(
  "@modelcontextprotocol/sdk/client/stdio.js",
);

export async function seed(callback) {
  const client = new Client({ name: "trial-setup", version: "1" });
  await client.connect(
    new StdioClientTransport({
      command: "node",
      args: ["--run", "mcp"],
      env: process.env,
    }),
  );
  const call = async (name, args = {}) => {
    const response = await client.callTool(
      { name, arguments: args },
      undefined,
      { timeout: 180_000 },
    );
    if (response.isError)
      throw new Error(name + ": " + JSON.stringify(response.content));
    return response.structuredContent ?? JSON.parse(response.content[0].text);
  };
  try {
    await callback(call);
  } finally {
    await client.close();
  }
}
