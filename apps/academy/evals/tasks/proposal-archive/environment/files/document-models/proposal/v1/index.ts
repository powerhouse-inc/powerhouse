import { proposalModel } from "./definition.js";
import { proposalAmendments } from "./modules/amendments.js";

export const proposalV1 = proposalModel.version({
  modules: [proposalAmendments],
});
