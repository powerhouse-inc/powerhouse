// Live Vetra with reactor-mcp. connectMcp talks to the project's `mcp` script
// over stdio, the server that .mcp.json registers for Claude Code, so an
// oracle calls the tools as the agent does. The first tool call starts the
// project's Vetra in the background when none runs, and Vetra keeps running
// after the client closes. vetraGraphqlUrl finds that Vetra, or starts it the
// same way, for a grader that reads the drive afterwards. It imports only
// node: modules, so an oracle can run it with Node alone.
import { spawn } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

export const PROJECT_DIR = "/app/project";

type ToolResult = {
  content?: { type: string; text?: string }[];
  structuredContent?: unknown;
  isError?: boolean;
};

export type McpClient = {
  /** The tool's result: its structured content, else its text parsed as JSON. Throws on a tool error. */
  call(tool: string, args?: Record<string, unknown>): Promise<any>;
  close(): void;
};

export async function connectMcp(
  projectDir: string = PROJECT_DIR,
): Promise<McpClient> {
  const child = spawn("node", ["--run", "mcp"], {
    cwd: projectDir,
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stderr = "";
  child.stderr.on("data", (chunk: Buffer) => {
    stderr = (stderr + chunk.toString()).slice(-4000);
  });
  const pending = new Map<
    number,
    { resolve: (result: any) => void; reject: (error: Error) => void }
  >();
  let buffer = "";
  child.stdout.on("data", (chunk: Buffer) => {
    buffer += chunk.toString();
    const lines = buffer.split("\n");
    buffer = lines.pop()!;
    for (const line of lines) {
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        continue;
      }
      const waiter = pending.get(message.id);
      if (!waiter) continue;
      pending.delete(message.id);
      if (message.error) waiter.reject(new Error(message.error.message));
      else waiter.resolve(message.result);
    }
  });
  child.stdin.on("error", () => {});
  child.on("exit", (code) => {
    for (const waiter of pending.values())
      waiter.reject(
        new Error(`the mcp script exited with ${code}:\n${stderr}`),
      );
    pending.clear();
  });

  const send = (message: object) =>
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  let nextId = 1;
  const request = (method: string, params: unknown): Promise<any> =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      send({ id, method, params });
    });

  await request("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "ph-evals", version: "1" },
  });
  send({ method: "notifications/initialized" });

  return {
    async call(tool, args = {}) {
      const result: ToolResult = await request("tools/call", {
        name: tool,
        arguments: args,
      });
      const text =
        result.content?.map((part) => part.text ?? "").join("") ?? "";
      if (result.isError) throw new Error(`${tool} failed: ${text}`);
      let value: any = result.structuredContent;
      if (value === undefined) {
        try {
          value = JSON.parse(text);
        } catch {
          value = text;
        }
      }
      // Reference controls use the same calls as the agents. Never record
      // the hidden verifier's own requests as agent actions.
      if (
        process.argv[1]?.startsWith("/solution/") &&
        (tool === "createDocument" || tool === "addActions")
      ) {
        mkdirSync("/logs/verifier", { recursive: true });
        appendFileSync(
          "/logs/verifier/tool-events.jsonl",
          JSON.stringify({
            server: "reactor-mcp",
            tool,
            args,
            ok: value?.success !== false,
            documentId: value?.documentId,
          }) + "\n",
        );
      }
      return value;
    },
    close() {
      child.stdin.end();
    },
  };
}

type VetraRuntime = { pid: number; switchboardUrl: string };

function readRuntime(projectDir: string): VetraRuntime | undefined {
  try {
    return JSON.parse(
      readFileSync(path.join(projectDir, ".ph/vetra-runtime.json"), "utf8"),
    );
  } catch {
    return undefined;
  }
}

async function answers(runtime: VetraRuntime | undefined): Promise<boolean> {
  if (!runtime) return false;
  const ready = new URL("/ready", runtime.switchboardUrl);
  return fetch(ready).then(
    (response) => response.ok,
    () => false,
  );
}

/**
 * The /graphql URL of the project's Vetra. When none answers, a tool call
 * through `connectMcp` starts it, on the storage in `.ph/`, which holds what
 * the agent wrote through reactor-mcp.
 */
export async function vetraGraphqlUrl(
  projectDir: string = PROJECT_DIR,
): Promise<string> {
  let runtime = readRuntime(projectDir);
  if (!(await answers(runtime))) {
    // A Vetra that is still shutting down makes `ph run vetra` refuse with
    // "already running" until it has exited.
    for (let attempt = 1; ; attempt++) {
      const mcp = await connectMcp(projectDir);
      try {
        await mcp.call("getDrives");
        break;
      } catch (error) {
        if (attempt >= 15 || !String(error).includes("already running"))
          throw error;
      } finally {
        mcp.close();
      }
      await new Promise((resolve) => setTimeout(resolve, 2_000));
    }
    runtime = readRuntime(projectDir);
    if (!(await answers(runtime)))
      throw new Error("reactor-mcp started no Vetra that answers /ready");
  }
  return runtime!.switchboardUrl;
}
