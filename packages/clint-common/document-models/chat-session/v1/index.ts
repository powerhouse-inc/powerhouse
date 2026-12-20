/**
 * Version 1 of the ChatSession model. ../index.ts materializes it as
 * ChatSessionV1.
 */
import { chatSessionModel } from "./definition.js";
import { agentOperations } from "./modules/agent.js";
import { systemOperations } from "./modules/system.js";
import { toolOperations } from "./modules/tool.js";
import { userOperations } from "./modules/user.js";

export const chatSessionV1 = chatSessionModel.version({
  modules: [systemOperations, userOperations, agentOperations, toolOperations],
});
