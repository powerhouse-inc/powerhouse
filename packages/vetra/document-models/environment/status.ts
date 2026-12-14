import type { EnvironmentV1 } from "./index.js";

export type EnvironmentState = ReturnType<
  typeof EnvironmentV1.utils.createDocument
>["state"]["global"];
export type EnvironmentStatus =
  | "CREATING"
  | "RUNNING"
  | "UPDATING"
  | "FAILED"
  | "STOPPED"
  | "REMOVING";

/** The one word that says how an environment is doing. */
export function statusOf(state: EnvironmentState): EnvironmentStatus {
  const { phase, running, failed } = state.rollout;
  if (state.removing) return "REMOVING";
  if (state.stopped) return "STOPPED";
  if (phase !== "IDLE") return running ? "UPDATING" : "CREATING";
  if (running) return "RUNNING";
  return failed ? "FAILED" : "CREATING";
}
