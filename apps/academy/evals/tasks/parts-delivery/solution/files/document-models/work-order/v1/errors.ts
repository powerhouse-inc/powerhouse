import { ph } from "document-model";

export const InvalidPartCode = ph.error("InvalidPartCode", {
  description:
    "A part code must start with P- followed by exactly five digits.",
});
