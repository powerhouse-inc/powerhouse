import { createRequire } from "node:module";
// The SDK is reactor-mcp's dependency; the switchboard does not declare it.
const sdk = createRequire(
  new URL("../../../packages/reactor-mcp/package.json", import.meta.url),
);
export type ToolResult = {
  structuredContent?: unknown;
  isError?: boolean;
  content?: unknown;
};
type McpClient = {
  connect(transport: unknown): Promise<void>;
  listTools(): Promise<{ tools: { name: string }[] }>;
  callTool(request: {
    name: string;
    arguments: Record<string, unknown>;
  }): Promise<ToolResult>;
  close(): Promise<void>;
};
const { Client } = sdk("@modelcontextprotocol/sdk/client/index.js") as {
  Client: new (info: { name: string; version: string }) => McpClient;
};
const { StreamableHTTPClientTransport } = sdk(
  "@modelcontextprotocol/sdk/client/streamableHttp.js",
) as {
  StreamableHTTPClientTransport: new (
    url: URL,
    options: { requestInit: RequestInit },
  ) => unknown;
};

export async function withMcpClient<T>(
  base: string,
  headers: Record<string, string>,
  run: (
    call: (name: string, args?: object) => Promise<ToolResult>,
  ) => Promise<T>,
): Promise<T> {
  const client = new Client({ name: "switchboard-test", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
      requestInit: { headers },
    }),
  );
  try {
    return await run((name, args = {}) =>
      client.callTool({ name, arguments: args as Record<string, unknown> }),
    );
  } finally {
    await client.close();
  }
}
