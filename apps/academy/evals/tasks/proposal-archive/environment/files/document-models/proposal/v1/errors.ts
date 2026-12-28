import { ph } from "document-model";

export const BlankAnswer = ph.error("BlankAnswer", {
  description: "An existing answer cannot be replaced with blank text.",
});
