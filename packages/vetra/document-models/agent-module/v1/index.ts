/**
 * Version 1 of the Agent model. To add version 2, copy this directory to
 * `v2`, set `version: 2` in its `definition.ts`, and list the new version in
 * `../index.ts` and in `../upgrades/index.ts`.
 */
import { agentModel } from "./definition.js";
import { agentBaseOperations } from "./modules/base-operations.js";

export const agentV1 = agentModel.version({
  modules: [agentBaseOperations],
});
