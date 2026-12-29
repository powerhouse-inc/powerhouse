import type { SwitchboardConfigInput } from "@powerhousedao/switchboard/config";
import {
  isGlobalProject,
  projectRenownUrl,
} from "@powerhousedao/shared/clis/identity";
import fs from "node:fs";
import path from "node:path";

/** `auth.renown.url` of the config file at `file`; undefined when none or unreadable. */
function configFileRenownUrl(file: string): string | undefined {
  try {
    const config = JSON.parse(fs.readFileSync(path.resolve(file), "utf8")) as {
      auth?: { renown?: { url?: unknown } };
    } | null;
    const url = config?.auth?.renown?.url;
    return typeof url === "string" && url.trim() ? url : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The Renown a project's Connect signs in at: the `connect.renown.url` its
 * powerhouse.config.json names, else its `auth.renown.url`, where its
 * switchboard checks credentials (`ph init --renown` writes both the same).
 * Never the global `~/.ph` project's.
 */
export function projectConnectRenownUrl(
  projectRoot: string,
): string | undefined {
  if (isGlobalProject(projectRoot)) return undefined;
  let named: unknown;
  try {
    const config = JSON.parse(
      fs.readFileSync(path.join(projectRoot, "powerhouse.config.json"), "utf8"),
    ) as { connect?: { renown?: { url?: unknown } } } | null;
    named = config?.connect?.renown?.url;
  } catch {
    // No config file, or unreadable: the auth Renown, if any.
  }
  return typeof named === "string" && named.trim()
    ? named.trim()
    : projectRenownUrl(projectRoot);
}

/**
 * With `sync.session: data-folder`, the project whose founding key
 * (`.ph/app.key.json`) signs the sync is this one, unless the host names
 * another (`sync.projectDir`). A package's host runs in the project too.
 */
export function withProjectAppKey(
  config: SwitchboardConfigInput,
  projectRoot: string,
): SwitchboardConfigInput {
  const sync = config.sync;
  if (sync?.session !== "data-folder" || sync.projectDir) return config;
  return { ...config, sync: { ...sync, projectDir: projectRoot } };
}

/**
 * The member's switchboard config with the project's Renown (`auth.renown.url`
 * of the powerhouse.config.json at `projectRoot`, where `ph login` logs in for
 * it) as its `auth.renown.url`, so it checks credentials there and the OS
 * user's login there operates it. Unless something closer names one: the env
 * (`RENOWN_URL`, already in `config`), the host
 * (`config.switchboard.auth.renown.url`), or the config file the host names
 * (`configFile`), which the server reads under the config.
 */
export function withProjectRenown(
  config: SwitchboardConfigInput,
  projectRoot: string,
): SwitchboardConfigInput {
  if (config.auth?.renown?.url) return config;
  if (config.configFile && configFileRenownUrl(config.configFile)) {
    return config;
  }
  const url = projectRenownUrl(projectRoot);
  if (!url) return config;
  return {
    ...config,
    auth: { ...config.auth, renown: { ...config.auth?.renown, url } },
  };
}
