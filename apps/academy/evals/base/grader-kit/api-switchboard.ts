import type { SwitchboardConfigInput } from "@powerhousedao/switchboard/config";
import { startSwitchboard } from "@powerhousedao/switchboard/server";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export async function openSwitchboard(settings: SwitchboardConfigInput = {}) {
  const userDataDir = await mkdtemp(join(tmpdir(), "academy-switchboard-"));
  const server = await startSwitchboard(
    {
      ...settings,
      server: { host: "127.0.0.1", port: 0, dev: true, ...settings.server },
      storage: {
        inMemory: true,
        userDataDir,
        pglite: { workers: false },
        ...settings.storage,
      },
      identity: { keypairPath: join(userDataDir, "instance.json") },
      auth: { credentialRefreshMs: 0, ...settings.auth },
      features: { mcp: false, workflows: false, ...settings.features },
      packages: { registryUrl: "http://127.0.0.1:1", ...settings.packages },
    },
    { signalHandlers: false },
  );
  return {
    server,
    origin: `http://127.0.0.1:${server.port}`,
  };
}
