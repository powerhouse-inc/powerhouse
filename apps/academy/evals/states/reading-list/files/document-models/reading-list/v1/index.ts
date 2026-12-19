import { readingListModel } from "./definition.js";
import { readingListBooks } from "./modules/books.js";

export const readingListV1 = readingListModel.version({
  modules: [readingListBooks],
});
