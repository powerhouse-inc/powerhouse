/**
 * Version 1 of the Reactor Group model. ../index.ts materializes it as
 * ReactorGroupV1.
 */
import { reactorGroupModel } from "./definition.js";
import { groupOperations } from "./modules/group.js";

export const reactorGroupV1 = reactorGroupModel.version({
  modules: [groupOperations],
});
