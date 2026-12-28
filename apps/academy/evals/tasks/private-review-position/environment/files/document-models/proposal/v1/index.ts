import { proposalModel } from "./definition.js";
import { proposalReview } from "./modules/review.js";

export const proposalV1 = proposalModel.version({
  modules: [proposalReview],
});
