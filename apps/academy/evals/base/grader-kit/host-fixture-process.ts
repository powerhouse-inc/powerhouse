import { spawn } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { PROJECT_ROOT } from "./host-check.js";

export function temporaryDir() {
  return mkdtempSync(join(tmpdir(), "ph-host-"));
}

export async function reservePort(port = 0) {
  const server = createServer((socket) => socket.destroy());
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw Error("No port assigned");
  return {
    port: address.port,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

export async function freePort() {
  const reservation = await reservePort();
  await reservation.close();
  return reservation.port;
}

export async function responds(url: string, status = 200) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(2500) });
    await response.body?.cancel();
    return response.status === status;
  } catch {
    return false;
  }
}

export function startProcess(
  command: string,
  args: string[],
  options: {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    uid?: number;
    gid?: number;
  } = {},
) {
  const dir = temporaryDir();
  const log = join(dir, "process.log");
  const fd = openSync(log, "w");
  const cwd = options.cwd ?? PROJECT_ROOT;
  const child = spawn(command, args, {
    cwd,
    env: {
      ...process.env,
      PH_USER_DATA_DIR: dir,
      PH_PGLITE_WORKERS: "false",
      pnpm_config_verify_deps_before_run: "false",
      RAYON_NUM_THREADS: "2",
      ...options.env,
    },
    uid: options.uid,
    gid: options.gid,
    detached: true,
    stdio: ["ignore", fd, fd],
  });
  closeSync(fd);
  let failed: Error | undefined;
  const exit = new Promise<void>((resolve) => {
    child.once("exit", () => resolve());
    child.once("error", (error) => {
      failed = error;
      resolve();
    });
  });
  const output = () =>
    readFileSync(log, "utf8").replace(
      /#ph-sign-in=\S+/g,
      "#ph-sign-in=[redacted]",
    );
  const exited = () =>
    failed || child.exitCode !== null || child.signalCode !== null;
  const signal = (name: NodeJS.Signals) => {
    if (!child.pid) return;
    try {
      process.kill(-child.pid, name);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
    }
  };
  return {
    output,
    async until(
      what: string,
      ready: () => boolean | Promise<boolean>,
      timeout = 185_000,
    ) {
      const deadline = Date.now() + timeout;
      while (!exited() && Date.now() < deadline) {
        if (await ready()) return;
        await delay(250);
      }
      if (failed) throw failed;
      throw Error(`Waiting for ${what} failed.\n${output().slice(-3500)}`);
    },
    async stop(verify?: () => Promise<void>, grace = 25_000) {
      if (!exited()) {
        signal("SIGINT");
        await Promise.race([exit, delay(grace, undefined, { ref: false })]);
      }
      try {
        if (!exited())
          throw Error(`Host did not shut down.\n${output().slice(-1500)}`);
        await verify?.();
      } finally {
        signal("SIGKILL");
      }
    },
  };
}

export function runHost(
  args: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
) {
  return startProcess(
    join(PROJECT_ROOT, "node_modules/.bin/ph-cli"),
    ["run", ...args],
    options,
  );
}
