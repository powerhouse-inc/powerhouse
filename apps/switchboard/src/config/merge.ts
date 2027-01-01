import type { SwitchboardConfigInput } from "./schema.js";

type Layer = SwitchboardConfigInput;
type Section = Record<string, unknown>;

// Storage variants and complete sets of route approvals are atomic.
const REPLACED_WHOLE = new Set([
  "attachments.storage",
  "storage.keyframes",
  "indexes",
]);

// The reactor-api auth keys whose env vars override a caller's option.
const ENV_WINS_AUTH = [
  "enabled",
  "admins",
  "operator",
  "resolveIdentity",
  "requireAuthenticatedCaller",
  "requireAuthenticatedCallerExemptPaths",
  "attachmentReadsFollowDocumentPolicy",
] as const;

function isPlainObject(value: unknown): value is Section {
  return (
    typeof value === "object" &&
    value !== null &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

function mergeSection(base: Section, over: Section, path: string): Section {
  const result: Section = { ...base };
  for (const [key, value] of Object.entries(over)) {
    if (value === undefined) continue;
    const at = path ? `${path}.${key}` : key;
    const current = result[key];
    result[key] =
      isPlainObject(value) && isPlainObject(current) && !REPLACED_WHOLE.has(at)
        ? mergeSection(current, value, at)
        : value;
  }
  return result;
}

/** Later layers win per key; arrays, maps and unions are replaced whole. */
export function mergeSwitchboardConfig(...layers: Layer[]): Layer {
  let merged: Section = {};
  for (const layer of layers) merged = mergeSection(merged, layer, "");
  return merged as Layer;
}

/**
 * A caller's layer over the env's, keeping each key's pre-config precedence.
 * `declaredComposition`: the caller boots a declared plugin composition.
 */
export function callerOverEnv(
  env: Layer,
  caller: Layer,
  options: { declaredComposition?: boolean } = {},
): Layer {
  const merged = mergeSwitchboardConfig(env, caller);
  const features: Section = { ...merged.features };
  const inspection: Section = { ...merged.inspection };
  const auth: Section = { ...merged.auth };

  const envAuth: Section = env.auth ?? {};
  for (const key of ENV_WINS_AUTH) {
    if (envAuth[key] !== undefined) auth[key] = envAuth[key];
  }
  // ACCESS and VETRA_GATE_* win one by one, so a caller's gate URL survives an
  // env that only sets the token, and the env's mode is never overridden.
  if (isPlainObject(envAuth.access)) {
    auth.access = mergeSection(
      isPlainObject(auth.access) ? auth.access : {},
      envAuth.access,
      "auth.access",
    );
  }
  if (env.features?.documentModelSubgraphs !== undefined) {
    features.documentModelSubgraphs = env.features.documentModelSubgraphs;
  }
  // An environment false switches a capability off whatever the caller or the
  // plugin composition says; a caller's own false still wins over an env true.
  if (env.features?.mcp === false || caller.features?.mcp === false) {
    features.mcp = false;
  }
  if (
    env.inspection?.enabled === false ||
    caller.inspection?.enabled === false
  ) {
    inspection.enabled = false;
  }
  if (env.features?.workflows === false) features.workflows = false;
  if (env.features?.privacy?.enabled === false) {
    features.privacy = { ...(features.privacy as Section), enabled: false };
  }
  // Under a declared composition a plugin's presence decides mcp and
  // workflows, not their env vars, except that an env false still switches
  // them off. Without one the env vars keep deciding.
  if (options.declaredComposition === true) {
    features.mcp = env.features?.mcp === false ? false : caller.features?.mcp;
    features.workflows =
      env.features?.workflows === false ? false : caller.features?.workflows;
  }

  return { ...merged, features, inspection, auth } as Layer;
}
