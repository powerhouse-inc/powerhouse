import { execFileSync, spawn } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

export const models = {
  haiku: "claude-haiku-5-5",
  sonnet: "claude-sonnet-5-6",
  luna: "gpt-6-luna",
} as const;
export type Model = keyof typeof models;

function subscriptionEnv() {
  // Never pass API credentials, alternative endpoints or provider overrides.
  const env = {
    ...process.env,
    CLAUDE_FORCE_OAUTH: "true",
  } as NodeJS.ProcessEnv;
  for (const key of Object.keys(env)) {
    if (
      /^(ANTHROPIC_|OPENAI_|AZURE_OPENAI_|CLAUDE_CODE_USE_|CODEX_API_KEY|CLAUDE_CODE_OAUTH_TOKEN|CLAUDE_CODE_SUBAGENT_MODEL)/.test(
        key,
      )
    )
      delete env[key];
  }
  return env;
}

export function checkSubscription(model: Model) {
  const options = { env: subscriptionEnv(), encoding: "utf8" as const };
  if (model === "luna") {
    // Codex prints login status on stderr.
    const status = execFileSync(
      "sh",
      ["-c", "codex login status 2>&1"],
      options,
    );
    if (!/logged in using chatgpt/i.test(status))
      throw new Error("Expected a ChatGPT subscription");
  } else {
    const status = JSON.parse(
      execFileSync("claude", ["auth", "status", "--json"], options),
    );
    if (
      !status.loggedIn ||
      status.authMethod !== "claude.ai" ||
      !status.subscriptionType
    )
      throw new Error("Expected a Claude subscription");
  }
}

export function events(dir: string) {
  const file = join(dir, "tools.jsonl");
  return existsSync(file)
    ? readFileSync(file, "utf8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line))
    : [];
}

export async function agent(
  model: Model,
  container: string,
  dir: string,
  instruction: string,
  reactor: boolean,
  timeout: number,
) {
  const cwd = mkdtempSync(join(tmpdir(), "academy-trial-"));
  const env = subscriptionEnv();
  const mcpEnv = Object.fromEntries(
    ["DOCKER_CONTEXT", "DOCKER_HOST", "DOCKER_CONFIG", "PATH"]
      .filter((name) => !!env[name])
      .map((name) => [name, env[name]]),
  );
  const servers = Object.fromEntries(
    (reactor ? ["project", "reactor-mcp"] : ["project"]).map((name) => [
      name,
      {
        command: process.execPath,
        args: [
          join(import.meta.dirname, "workspace.ts"),
          container,
          join(dir, "tools.jsonl"),
          name,
        ],
        env: mcpEnv,
      },
    ]),
  );
  const prompt = [
    "The offline Powerhouse project at /app/project is writable through the project MCP tools. Use project.shell, project.read_file, project.write_file and project.replace_text for all project work. Your local directory is empty. Each project.shell call starts in /app/project. Read its AGENTS.md first. The project already has its dependencies. Complete the request in the project, run relevant checks and briefly report the result.",
    instruction,
  ].join("\n\n");
  writeFileSync(join(dir, "instruction.md"), prompt);
  const codex = model === "luna";
  const args = codex
    ? [
        "exec",
        "--strict-config",
        "--skip-git-repo-check",
        "--ephemeral",
        "--ignore-user-config",
        "--no-subagents",
        "--disable",
        "shell_tool",
        "--disable",
        "apps",
        "--disable",
        "plugins",
        "-c",
        'web_search="disabled"',
        "-c",
        'approval_policy="never"',
        "--sandbox",
        "workspace-write",
        ...Object.entries(servers).flatMap(([name, server]) => [
          "-c",
          `mcp_servers.${name}.command=${JSON.stringify(server.command)}`,
          "-c",
          `mcp_servers.${name}.args=${JSON.stringify(server.args)}`,
          "-c",
          `mcp_servers.${name}.env_vars=${JSON.stringify(Object.keys(server.env))}`,
          "-c",
          `mcp_servers.${name}.default_tools_approval_mode="approve"`,
          "-c",
          `mcp_servers.${name}.tool_timeout_sec=150`,
          "-c",
          `mcp_servers.${name}.required=true`,
        ]),
        "-m",
        models[model],
        "--json",
        prompt,
      ]
    : [
        "-p",
        "--model",
        models[model],
        "--no-session-persistence",
        "--output-format",
        "json",
        "--tools",
        "",
        "--allowedTools",
        ...Object.keys(servers).map((name) => "mcp__" + name),
        "--permission-mode",
        "dontAsk",
        "--disable-slash-commands",
        "--setting-sources",
        "",
        "--strict-mcp-config",
        "--mcp-config",
        JSON.stringify({ mcpServers: servers }),
        "--",
        prompt,
      ];
  let out = "",
    err = "";
  try {
    const child = spawn(codex ? "codex" : "claude", args, {
      cwd,
      env,
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
    });
    child.stdout.setEncoding("utf8").on("data", (chunk) => {
      out += chunk;
    });
    child.stderr.setEncoding("utf8").on("data", (chunk) => {
      err = (err + chunk).slice(-4000);
    });
    const stop = (signal: NodeJS.Signals) => {
      if (!child.pid) return;
      try {
        process.kill(-child.pid, signal);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
      }
    };
    const deadline: { forceKill?: NodeJS.Timeout } = {};
    const timer = setTimeout(() => {
      stop("SIGTERM");
      deadline.forceKill = setTimeout(() => stop("SIGKILL"), 5000);
    }, timeout * 1000);
    let code;
    try {
      code = await new Promise<number | null>((resolve, reject) => {
        child.on("error", reject);
        child.on("close", resolve);
      });
    } finally {
      clearTimeout(timer);
      clearTimeout(deadline.forceKill);
    }
    const records = out
      .trim()
      .split("\n")
      .flatMap((line) => {
        try {
          return [JSON.parse(line)];
        } catch {
          return [];
        }
      });
    const last = records.at(-1);
    const final = codex
      ? records.findLast((e) => e.item?.type === "agent_message")?.item.text
      : last?.result;
    const calls = events(dir);
    const error = deadline.forceKill
      ? "time limit"
      : code !== 0 ||
          (codex
            ? last?.type !== "turn.completed"
            : last?.is_error || last?.subtype !== "success")
        ? String(
            last?.error?.message ??
              last?.message ??
              final ??
              (err || "No completion"),
          ).slice(-1500)
        : !codex && !Object.keys(last?.modelUsage ?? {}).includes(models[model])
          ? "Unexpected Claude model"
          : !calls.length
            ? "No project tool calls"
            : null;
    const info = {
      model: models[model],
      error,
      code,
      final,
      usage: last?.usage,
      calls: calls.length,
      ...(codex
        ? {}
        : {
            modelUsage: last?.modelUsage,
            permissionDenials: last?.permission_denials?.length,
          }),
    };
    writeFileSync(join(dir, "agent.json"), JSON.stringify(info, null, 2));
    if (error && err) writeFileSync(join(dir, "client-error.log"), err);
    return info;
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
