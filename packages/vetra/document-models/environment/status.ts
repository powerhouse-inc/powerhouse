import type { Environment, EnvironmentV1 } from "./index.js";

/** The global state of the latest version of the Environment document. */
export type EnvironmentState = ReturnType<
  typeof Environment.utils.createDocument
>["state"]["global"];
/** The global state of version 1, a document not upgraded yet. */
export type EnvironmentV1State = ReturnType<
  typeof EnvironmentV1.utils.createDocument
>["state"]["global"];
export type EnvironmentStatus =
  | "CREATING"
  | "RUNNING"
  | "UPDATING"
  | "FAILED"
  | "STOPPED"
  | "REMOVING";

/**
 * The one word that says how an environment is doing. It reads only fields
 * both versions have, so it takes either version's state.
 */
export function statusOf(
  state: EnvironmentState | EnvironmentV1State,
): EnvironmentStatus {
  const { phase, running, failed } = state.rollout;
  if (state.removing) return "REMOVING";
  if (state.stopped) return "STOPPED";
  if (phase !== "IDLE") return running ? "UPDATING" : "CREATING";
  if (running) return "RUNNING";
  return failed ? "FAILED" : "CREATING";
}
