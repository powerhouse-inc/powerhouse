import { ph } from "document-model";

export const EmptyTitle = ph.error("EmptyTitle", {
  description: "The book's title is an empty string.",
});
