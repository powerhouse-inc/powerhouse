/**
 * Version 1 of the Connection model. ../index.ts materializes it as ConnectionV1.
 */
import { connectionModel } from "./definition.js";
import { connectionConnection } from "./modules/connection.js";
import { connectionConfig } from "./modules/config.js";
import { connectionHealth } from "./modules/health.js";

export const connectionV1 = connectionModel.version({
  modules: [connectionConnection, connectionConfig, connectionHealth],
});
