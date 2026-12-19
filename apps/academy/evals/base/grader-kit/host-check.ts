// Host check: load and check the project's hosts as `ph run` does, without
// starting them. The kit runs from eval-grader/grader-kit/ in the project.
import path from "node:path";
import { checkHost, loadHost } from "@powerhousedao/host-core";

export const PROJECT_ROOT = path.resolve(import.meta.dirname, "../..");

/** The issues `ph run <name>` would stop on, its warnings, and deferred tokens. */
export function checkProjectHost(
  name: string,
  options: { verb?: string; env?: Record<string, string> } = {},
) {
  return checkHost(name, {
    projectRoot: PROJECT_ROOT,
    env: options.env ?? {},
    verb: options.verb,
  });
}

/** The host definition in hosts/<name>/host.js. */
export const loadProjectHost = (name: string) => loadHost(PROJECT_ROOT, name);
