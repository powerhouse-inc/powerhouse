import { invoiceModel } from "./definition.js";
import { invoiceLines } from "./modules/lines.js";

export const invoiceV1 = invoiceModel.version({
  modules: [invoiceLines],
});
