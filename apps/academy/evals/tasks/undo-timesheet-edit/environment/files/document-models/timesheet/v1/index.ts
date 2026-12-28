import { timesheetModel } from "./definition.js";
import { timesheetEntries } from "./modules/entries.js";

export const timesheetV1 = timesheetModel.version({
  modules: [timesheetEntries],
});
