import {
  announceSignInLinks,
  describeInstance,
  isAlreadyRunning,
  loadHost,
  ONE_SHOT_VERBS,
  readProjectName,
  runningInstance,
  runRecordKey,
  signInLinksOf,
  STORE_VERBS,
  type AlreadyRunning,
  type RunningInstance,
} from "@powerhousedao/host-core";
import { outputsSchema as connectOutputsSchema } from "@powerhousedao/ph-run/runners/connect";
import { outputsSchema as switchboardOutputsSchema } from "@powerhousedao/ph-run/runners/switchboard";
import { startRun, type StartRunArgs } from "@powerhousedao/ph-run/start-run";
import { yellow } from "colorette";
import { z } from "zod";
import { refreshAgentsMd } from "../../utils/agents-md.js";
import { vetraRuntimeRefusal } from "../../utils/vetra-instance.js";
import {
  clearVetraRuntime,
  syncMcpPortNotices,
  vetraRuntimeRecord,
  writeVetraRuntime,
  type VetraRuntimeRecord,
} from "../../utils/vetra-runtime.js";

/**
 * `ph run dev` (and `ph run vetra` in a project with that host): the dev host
 * is the generic compound runner over a switchboard and a connect member, so
 * nothing below `ph run` knows it is the dev stack. What makes the stack the
 * project's own is done here around startRun: refuse while another one holds
 * the project, publish `.ph/vetra-runtime.json` once the stack is ready,
 * clear it on exit, and correct a drifted `.mcp.json`. `--restart` is its own
 * argument, not a runner's: it stops the recorded Vetra first.
 */
export async function runVetraHost(args: StartRunArgs): Promise<unknown> {
  const verb = args.verb ?? "run";
  // `build` starts nothing; a store verb is refused for a compound.
  if (ONE_SHOT_VERBS.has(verb) || STORE_VERBS.has(verb)) {
    return startRun(args);
  }
  const projectDir = args.projectRoot ?? process.cwd();
  await refreshAgentsMd(projectDir);
  const projectName = readProjectName(projectDir);
  const restart = args.argv?.includes(RESTART_FLAG) ?? false;
  if (restart) {
    const { stopVetra } = await import("../../utils/vetra-launcher.js");
    await stopVetra({
      projectDir,
      projectName,
      onProgress: (message) => console.log(message),
    });
  }
  const argv = args.argv?.filter((arg) => arg !== RESTART_FLAG) ?? [];
  // One instance per (host, data folder): a second start is the running
  // one, shown. A stack with no run record (an earlier version's) is refused.
  const running =
    argv.length === 0
      ? await runningDevHost(projectDir, args.host, projectName)
      : undefined;
  if (running && running.pid !== process.pid) {
    console.log(describeInstance(running));
    // How a page that lost its sign-in gets a fresh link (F3d).
    announceSignInLinks(signInLinksOf(running.record));
    return { running } satisfies AlreadyRunning;
  }
  const refusal = await vetraRuntimeRefusal(projectDir, projectName);
  if (refusal) throw new Error(refusal);

  const result = await startRun(restart ? { ...args, argv } : args);
  if (isAlreadyRunning(result)) return result;
  publishVetraRuntime(projectDir, projectName, result);
  return result;
}

/** The live instance of the host `ref` names. A host that does not load is
 * startRun's to report. */
async function runningDevHost(
  projectDir: string,
  ref: string,
  projectName: string,
): Promise<RunningInstance | undefined> {
  let key: string;
  try {
    const loaded = await loadHost(projectDir, ref);
    key = runRecordKey(loaded.host.name, loaded.package?.name);
  } catch {
    return undefined;
  }
  return runningInstance(projectDir, key, { projectName });
}

/** `ph run dev --restart`, which `ph dev --restart` is sugar for. */
const RESTART_FLAG = "--restart";

const startedSchema = z.object({
  started: z.array(z.object({ outputs: z.unknown() })),
});

const portOf = (url: string) => Number(new URL(url).port);

function firstMatch<T>(
  schema: z.ZodType<T>,
  candidates: unknown[],
): T | undefined {
  for (const candidate of candidates) {
    const match = schema.safeParse(candidate);
    if (match.success) return match.data;
  }
  return undefined;
}

/**
 * The record of a ready compound: its members are told apart by the outputs
 * their runners publish, since a host file is free to name them.
 */
export function vetraRecordOfRun(
  projectName: string,
  result: unknown,
): VetraRuntimeRecord | undefined {
  const parsed = startedSchema.safeParse(result);
  const outputs = parsed.success
    ? parsed.data.started.map((member) => member.outputs)
    : [];
  const switchboard = firstMatch(switchboardOutputsSchema, outputs);
  if (!switchboard) return undefined;
  const connect = firstMatch(connectOutputsSchema, outputs);
  return vetraRuntimeRecord({
    projectName,
    switchboardPort: portOf(switchboard.origin),
    // Vite may have taken another port, and the base path is Connect's.
    connectPort: connect ? portOf(connect.origin) : 0,
    switchboardUrl: switchboard.endpoints.graphql,
    mcpUrl: switchboard.endpoints.mcp,
    connectUrl: connect?.endpoints.connect,
  });
}

/**
 * Publishes the record of the stack startRun returned and syncs the MCP
 * configs to its port. Returns what clears the record again; it also runs on
 * exit. No SIGINT/SIGTERM handler: the compound owns the exit, and its
 * process.exit reaches the exit event.
 */
export function publishVetraRuntime(
  projectDir: string,
  projectName: string,
  result: unknown,
): () => void {
  const record = vetraRecordOfRun(projectName, result);
  if (!record) {
    console.warn(
      yellow(
        "No switchboard member is running, so .ph/vetra-runtime.json is not written and `ph mcp` will not find this stack.",
      ),
    );
    return () => {};
  }
  // Record what the stack actually bound, so a second Vetra can tell a live
  // instance from a stale file, and so an agent can see the real ports.
  writeVetraRuntime(projectDir, record);
  // A restarted Vetra may already have written its own.
  const release = () => clearVetraRuntime(projectDir, process.pid);
  process.on("exit", release);

  for (const notice of syncMcpPortNotices(projectDir, record.switchboardPort)) {
    console.log(yellow(notice));
  }
  return release;
}
