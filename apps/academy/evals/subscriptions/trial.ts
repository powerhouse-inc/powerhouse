import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { agent, models, type Model } from "./agent.ts";
import { digest, runtime, suite, type Images } from "./images.ts";
import { docker } from "./process.ts";

export type Run = {
  task: string;
  condition: "docs" | "no-docs";
  actor: Model | "oracle" | "starter" | `broken-${string}`;
  attempt: number;
};

type Replay = Pick<Run, "attempt"> & {
  image: string;
  memoryMiB: number;
  agentSeconds: number;
};

export async function trial(
  images: Images,
  run: Run,
  sharedHash: string,
  replay?: Replay,
) {
  const { task, condition, actor, attempt } = run;
  const dir = join(
    images.out,
    "trials",
    task,
    condition,
    actor,
    String(attempt),
  );
  mkdirSync(join(dir, ".."), { recursive: true });
  mkdirSync(dir);
  const target = join(suite, "tasks", task);
  const log = join(dir, "verify.log");
  const start = Date.now();
  const result = {
    ...run,
    startedAt: new Date(start).toISOString(),
    seconds: 0,
    model: Object.hasOwn(models, actor) ? models[actor as Model] : null,
    runtime: runtime(task),
    sharedHash,
    memoryMiB: replay?.memoryMiB ?? 5120,
    regradedFrom: replay?.attempt ?? null,
    taskHash: digest(target),
    docsHash: images.docs.hash,
    image: "",
    agentSeconds: 0,
    reward: null as number | null,
    reason: "",
    error: null as string | null,
  };
  let id = "";
  const copy = (from: string, path: string) =>
    docker(["cp", from, id + ":" + path]);
  const exec = (cmd: string, options = {}) =>
    docker(["exec", "-i", id, "bash", "-ec", cmd], options);
  try {
    const image = replay?.image ?? (await images.trial(task, condition));
    result.image = await docker([
      "image",
      "inspect",
      "--format",
      "{{.Id}}",
      image,
    ]);
    id = await docker([
      "run",
      "--detach",
      "--init",
      "--network",
      "none",
      "--cpus",
      "2",
      "--memory",
      result.memoryMiB + "m",
      "--label",
      "academy-evals=subscription",
      "-e",
      "CI=true",
      "-e",
      "NO_COLOR=1",
      "-e",
      "npm_config_offline=true",
      result.image,
      "sleep",
      "infinity",
    ]);
    if (!/^[a-f0-9]{64}$/.test(id))
      throw new Error("Docker returned no container ID");
    const instruction = readFileSync(join(target, "instruction.md"), "utf8");
    const metadata = readFileSync(join(target, "task.toml"), "utf8");
    await exec(
      `if [ -e /opt/ph-evals/wait-for-setup ]; then
      timeout 240 bash -c 'until [ -e /tmp/fixture-ready ]; do sleep 1; done'
    fi`,
      { log, timeout: 250 },
    );
    const agentStart = Date.now();
    if (replay) {
      // Restore only submitted source changes, never rerun the model. The
      // snapshot cannot reproduce live databases, remote writes or tool state.
      if (
        !result.model ||
        /reactor-mcp|Vetra Studio/i.test(instruction) ||
        (await exec("test ! -e /opt/ph-evals/wait-for-setup || echo live"))
      )
        throw new Error("A stateful task cannot be replayed from a patch");
      const from = join(dir, "..", String(replay.attempt));
      for (const file of [
        "agent.json",
        "instruction.md",
        "changes.patch",
        "tools.jsonl",
      ])
        copyFileSync(join(from, file), join(dir, file));
      result.agentSeconds = replay.agentSeconds;
      await copy(join(dir, "changes.patch"), "/tmp/changes.patch");
      await exec(
        "git apply --allow-empty --binary /tmp/changes.patch && mkdir -p /logs/verifier",
      );
      await copy(join(dir, "tools.jsonl"), "/logs/verifier/tool-events.jsonl");
    } else if (result.model) {
      const timeout = Number(
        /\[agent\]\s*timeout_sec\s*=\s*(\d+)/.exec(metadata)?.[1] ?? 1800,
      );
      const response = await agent(
        actor as Model,
        id,
        dir,
        instruction,
        /reactor-mcp|Vetra Studio/i.test(instruction),
        timeout,
      );
      result.agentSeconds = (Date.now() - agentStart) / 1000;
      if (response.error) throw new Error(response.error);
      // Transfer the host's record only after the agent has finished.
      await exec("mkdir -p /logs/verifier");
      await copy(join(dir, "tools.jsonl"), "/logs/verifier/tool-events.jsonl");
      await exec(
        "git add -N . && git diff --binary refs/ph-evals/start > /tmp/changes.patch",
      );
      await docker([
        "cp",
        id + ":/tmp/changes.patch",
        join(dir, "changes.patch"),
      ]);
    } else if (actor !== "starter") {
      await copy(join(target, "solution"), "/solution");
      await copy(join(suite, "base/grader-kit"), "/solution/grader-kit");
      if (actor !== "oracle") {
        await exec("cp /solution/solve.sh /solution/oracle.sh");
        await copy(
          join(target, "solution/broken", actor.slice(7) + ".sh"),
          "/solution/solve.sh",
        );
      }
      await exec("bash /solution/solve.sh", { log, timeout: 600 });
    }
    await copy(join(target, "tests"), "/tests");
    await copy(join(suite, "base/grader-kit"), "/tests/grader-kit");
    if (!existsSync(join(target, "tests/test.sh")))
      await copy(join(suite, "base/test.sh"), "/tests/test.sh");
    const verifierTimeout = Number(
      /\[verifier\]\s*timeout_sec\s*=\s*(\d+)/.exec(metadata)?.[1] ?? 600,
    );
    await exec("bash /tests/test.sh", { log, timeout: verifierTimeout });
    await docker(["cp", id + ":/logs/verifier", join(dir, "verifier")]);
    const verifier = readFileSync(log, "utf8");
    const memory = await exec(
      "cat /sys/fs/cgroup/memory.events 2>/dev/null || true",
    );
    writeFileSync(join(dir, "memory.txt"), memory);
    if (
      /^oom_kill [1-9]/m.test(memory) ||
      /exit code 137|^Killed$|heap out of memory/i.test(verifier)
    )
      throw new Error("Out of memory or killed process during trial");
    if (existsSync(join(dir, "verifier/pending-tool.json")))
      throw new Error("Required tool trace missing");
    const reason = [...verifier.matchAll(/^reward ([01]): (.*)$/gm)].at(-1);
    if (
      !reason ||
      reason[1] !==
        readFileSync(join(dir, "verifier/reward.txt"), "utf8").trim()
    )
      throw new Error("Missing or inconsistent grader result");
    result.reason = reason[2]!;
    if (/^(invalid grader:|no-docs condition, but)/.test(result.reason))
      throw new Error(result.reason);
    result.reward = Number(reason[1]);
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error);
    if (/^[a-f0-9]{64}$/.test(id)) {
      await docker(["logs", "--tail", "120", id], {
        log: join(dir, "container.log"),
        allowFailure: true,
      }).catch(() => {});
    }
  } finally {
    if (/^[a-f0-9]{64}$/.test(id))
      await docker(["rm", "-f", id], { allowFailure: true });
    result.seconds = (Date.now() - start) / 1000;
    writeFileSync(
      join(dir, "result.json"),
      JSON.stringify(result, null, 2) + "\n",
    );
  }
  return result;
}
