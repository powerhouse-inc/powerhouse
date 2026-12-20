/**
 * The operation errors of version 1 of powerhouse/processor.
 * Each operation lists the errors it throws.
 */
import { ph } from "document-model";

export const UnsupportedProcessorTypeError = ph.error(
  "UnsupportedProcessorTypeError",
  {
    code: "UNSUPPORTED_PROCESSOR_TYPE",
    description:
      "The processor type is not `analytics` or `relational`, the kinds codegen can generate.",
  },
);
