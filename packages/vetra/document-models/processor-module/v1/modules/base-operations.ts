import {
  AddDocumentTypeInput,
  AddProcessorAppInput,
  processorModuleModel,
  RemoveDocumentTypeInput,
  RemoveProcessorAppInput,
  SetProcessorNameInput,
  SetProcessorStatusInput,
  SetProcessorTypeInput,
} from "../definition.js";

import {
  PROCESSOR_APPS,
  type ProcessorApp,
} from "@powerhousedao/shared/processors";
import { UnsupportedProcessorTypeError } from "../errors.js";

import { isProcessorType, PROCESSOR_TYPES } from "../utils.js";

export const processorModuleBaseOperations = processorModuleModel.module(
  "base_operations",
  {
    description:
      "Set the processor's identity, kind, lifecycle status, subscribed document types, and attached drive apps.",
    operations: (scopes) => ({
      setProcessorName: scopes.global({
        description:
          "Set the display name of the processor. Also determines the generated folder name under `processors/`.",
        input: SetProcessorNameInput,
        reduce(state, input) {
          const trimmedName = input.name.trim();
          if (trimmedName === "") {
            throw new Error("Processor name cannot be empty");
          }
          state.name = trimmedName;
        },
      }),
      setProcessorType: scopes.global({
        description:
          "Set the processor implementation kind: `analytics` or `relational`. Determines which scaffold codegen emits. Any other value is rejected with UnsupportedProcessorTypeError.",
        input: SetProcessorTypeInput,
        errors: [UnsupportedProcessorTypeError],
        reduce(state, input) {
          const trimmedType = input.type.trim();
          if (trimmedType === "") {
            throw new Error("Processor type cannot be empty");
          }
          if (!isProcessorType(trimmedType)) {
            throw new UnsupportedProcessorTypeError(
              `UnsupportedProcessorTypeError: "${trimmedType}" is not a processor type. Use one of: ${PROCESSOR_TYPES.join(", ")}.`,
            );
          }
          state.type = trimmedType;
        },
      }),
      addDocumentType: scopes.global({
        description:
          "Subscribe the processor to a document type. Caller supplies a stable id so the entry can be removed later.",
        input: AddDocumentTypeInput,
        reduce(state, input) {
          // Check for duplicate ID
          const existingId = state.documentTypes.find(
            (dt) => dt.id === input.id,
          );
          if (existingId) {
            throw new Error(
              `Document type with id "${input.id}" already exists`,
            );
          }

          state.documentTypes.push({
            id: input.id,
            documentType: input.documentType,
          });
        },
      }),
      removeDocumentType: scopes.global({
        description:
          "Unsubscribe the processor from a document type by removing its entry id.",
        input: RemoveDocumentTypeInput,
        reduce(state, input) {
          state.documentTypes = state.documentTypes.filter(
            (documentType) => documentType.id !== input.id,
          );
        },
      }),
      addProcessorApp: scopes.global({
        description:
          "Attach the processor to a drive app by name. The processor will run in the context of that app.",
        input: AddProcessorAppInput,
        reduce(state, input) {
          const { processorApp } = input;
          if (!PROCESSOR_APPS.includes(processorApp as ProcessorApp)) {
            throw new Error(
              `${processorApp} is not a valid processor app. Must be one of ${PROCESSOR_APPS.join(", ")}.`,
            );
          }
          state.processorApps = [
            ...new Set([...state.processorApps, processorApp]),
          ];
        },
      }),
      removeProcessorApp: scopes.global({
        description:
          "Detach the processor from a drive app by name. No-op if the app is not currently attached.",
        input: RemoveProcessorAppInput,
        reduce(state, input) {
          const { processorApp } = input;
          state.processorApps = state.processorApps.filter(
            (p) => p !== processorApp,
          );
        },
      }),
      setProcessorStatus: scopes.global({
        description:
          "Move the processor between DRAFT and CONFIRMED. Codegen only runs once the status is CONFIRMED.",
        input: SetProcessorStatusInput,
        reduce(state, input) {
          state.status = input.status;
        },
      }),
    }),
  },
);
