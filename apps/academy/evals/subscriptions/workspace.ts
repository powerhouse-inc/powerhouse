// This process, the model CLIs and their credentials stay on the host. The
// only workspace visible through this server is a fresh, offline container.
import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

const [, , container, log, server] = process.argv;
if (!container || !/^[a-f0-9]{64}$/.test(container) || !log)
  throw new Error("Missing trial container or log");

const input = createInterface({ input: process.stdin });
const record = (event: object) =>
  appendFileSync(
    log,
    JSON.stringify({ time: new Date().toISOString(), server, ...event }) + "\n",
  );
const send = (event: object) =>
  process.stdout.write(JSON.stringify(event) + "\n");
const args = ["exec", "-i", "-w", "/app/project", container];

if (server === "reactor-mcp") {
  // Pass through the project's actual MCP protocol. Record completed calls
  // on the host so project-side scripts cannot masquerade as tool use.
  const child = spawn("docker", [...args, "node", "--run", "mcp"], {
    stdio: ["pipe", "pipe", "inherit"],
  });
  const pending = new Map();
  input.on("line", (line) => {
    const message = JSON.parse(line);
    if (message.method === "tools/call")
      pending.set(message.id, message.params);
    child.stdin.write(line + "\n");
  });
  input.on("close", () => child.stdin.end());
  child.on("close", (status) => process.exit(status ?? 1));
  createInterface({ input: child.stdout }).on("line", (line) => {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (message.jsonrpc !== "2.0") return;
    const call = pending.get(message.id);
    if (call) {
      const result = message.result;
      let value = result?.structuredContent ?? result?.content?.[0]?.text;
      if (typeof value === "string") {
        try {
          value = JSON.parse(value);
        } catch {
          /* plain text */
        }
      }
      record({
        tool: call.name,
        args: call.arguments,
        ok:
          !!result &&
          !result.isError &&
          (call.name === "addActions"
            ? value?.success === true
            : value?.success !== false),
        documentId: value?.documentId,
      });
      pending.delete(message.id);
    }
    send(message);
  });
} else {
  const tools = [
    {
      name: "shell",
      description:
        "Run a Bash command in /app/project in the offline trial. Each call starts there. Use for listings, search, code generation, commands and tests. Output capped at 16 KiB. Timeout 120s.",
      fields: ["command"],
    },
    {
      name: "read_file",
      description:
        "Read a UTF-8 file given a path in the trial. Use shell with sed for long files.",
      fields: ["path"],
    },
    {
      name: "write_file",
      description:
        "Write the complete UTF-8 contents of a file, creating parent directories.",
      fields: ["path", "content"],
    },
    {
      name: "replace_text",
      description:
        "Replace one exact, unique string in a UTF-8 file. Include sufficient context.",
      fields: ["path", "old_text", "new_text"],
    },
  ];
  const textResult = (text: string, isError = false) => ({
    content: [{ type: "text", text }],
    isError,
  });
  const edit = `
    const fs = require("node:fs");
    const path = process.argv[1];
    const args = JSON.parse(fs.readFileSync(0, "utf8"));
    let body = args.content;
    if (body === undefined) {
      const src = fs.readFileSync(path, "utf8");
      if (!args.old_text || src.split(args.old_text).length !== 2)
        throw new Error("old_text must occur exactly once");
      body = src.replace(args.old_text, () => args.new_text);
    }
    fs.mkdirSync(require("node:path").dirname(path), { recursive: true });
    fs.writeFileSync(path, body);
    console.log("Wrote " + path);`;

  async function call(name: string, params?: Record<string, string>) {
    const tool = tools.find((entry) => entry.name === name);
    if (
      !tool ||
      !params ||
      tool.fields.some((key) => typeof params[key] !== "string")
    )
      return textResult("Provide all required arguments as strings", true);
    // A copied project can link its node_modules to the installed workspace.
    // pnpm's pre-run install would delete that shared tree, including the docs.
    // Explicit package commands still run normally in the offline container.
    const cmd =
      name === "shell"
        ? [
            "env",
            "pnpm_config_verify_deps_before_run=false",
            "bash",
            "-c",
            params.command!,
          ]
        : name === "read_file"
          ? ["cat", "--", params.path!]
          : ["node", "-e", edit, "--", params.path!];
    const child = spawn(
      "docker",
      [...args, "timeout", "-k", "3s", "120s", ...cmd],
      { timeout: 135000, killSignal: "SIGKILL" },
    );
    child.stdin.on("error", () => {});
    child.stdin.end(
      name === "write_file" || name === "replace_text"
        ? JSON.stringify(
            Object.fromEntries(tool.fields.map((key) => [key, params[key]])),
          )
        : "",
    );
    let head = "",
      tail = "",
      size = 0;
    function output(chunk: string) {
      size += chunk.length;
      head = (head + chunk).slice(0, 12000);
      tail = (tail + chunk).slice(-4000);
    }
    for (const stream of [child.stdout, child.stderr])
      stream.setEncoding("utf8").on("data", output);
    const code = await new Promise<number | null>((resolve, reject) => {
      child.on("error", reject);
      child.on("close", resolve);
    });
    const body =
      size > 16000
        ? head + "\n… truncated …\n" + tail
        : head + tail.slice(Math.min(0, 12000 - size) || tail.length);
    const ok = code === 0;
    record({
      tool: name,
      command: params.command,
      path: params.path,
      code,
      size,
      ok,
    });
    return textResult(`exit ${code}\n${body}`, !ok);
  }

  async function respond(line: string) {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return send({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error" },
      });
    }
    const { id, method, params } = message;
    if (id === undefined) return;
    try {
      let result;
      if (method === "initialize")
        result = {
          protocolVersion: params.protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: "project", version: "1" },
        };
      else if (method === "tools/list")
        result = {
          tools: tools.map(({ name, description, fields }) => ({
            name,
            description,
            inputSchema: {
              type: "object",
              properties: Object.fromEntries(
                fields.map((key) => [key, { type: "string" }]),
              ),
              required: fields,
              additionalProperties: false,
            },
          })),
        };
      else if (method === "tools/call")
        result = await call(params.name, params.arguments);
      else if (method === "ping") result = {};
      else
        return send({
          jsonrpc: "2.0",
          id,
          error: { code: -32601, message: "Unknown method" },
        });
      send({ jsonrpc: "2.0", id, result });
    } catch (error) {
      send({
        jsonrpc: "2.0",
        id,
        error: { code: -32603, message: String(error) },
      });
    }
  }
  input.on("line", (line) => void respond(line));
}
