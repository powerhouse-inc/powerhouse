import { workOrderModel } from "./definition.js";
import { workOrderSupplies } from "./modules/supplies.js";

export const workOrderV1 = workOrderModel.version({
  modules: [workOrderSupplies],
});
