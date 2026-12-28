import { workOrderModel } from "./definition.js";
import { workOrderService } from "./modules/service.js";

export const workOrderV1 = workOrderModel.version({
  modules: [workOrderService],
});
