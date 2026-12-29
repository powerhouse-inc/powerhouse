/**
 * Version 1 of the Processor Module document model: its metadata, its state
 * types and its operations' inputs. Migrated from the stored specification by
 * ph migrate; with the modules, this file is now the model's source of truth.
 */
import { defineDocumentModel, ph } from "document-model";

export const DocumentTypeItem = ph.object("DocumentTypeItem", {
  description:
    "A document type id (e.g. 'my-org/invoice') attached to the processor with a stable entry id.",
  fields: {
    id: ph.OID({
      required: true,
      description: "Stable identifier for the entry; used to remove it.",
    }),
    documentType: ph.String({
      required: true,
      description: "Document type id this processor subscribes to.",
    }),
  },
});

export const StatusType = ph.enum("StatusType", {
  description:
    "Lifecycle status of a module definition.\n- DRAFT: still being edited; codegen does not run.\n- CONFIRMED: locked in; codegen produces the corresponding scaffold.",
  values: ["DRAFT", "CONFIRMED"],
});

export const ProcessorModuleState = ph.object("ProcessorModuleState", {
  description:
    "Configuration for a processor contributed by the package. A processor receives\noperations from documents of matching types and runs server-side logic (e.g.\nbuilding a read model, indexing, syncing to an external system).",
  fields: {
    name: ph.String({
      required: true,
      description:
        "Display name of the processor. Also determines the generated folder name under `processors/`.",
    }),
    type: ph.String({
      required: true,
      description:
        "Processor implementation kind: `analytics` or `relational`. Determines which scaffold codegen emits; codegen generates nothing for any other value.",
    }),
    documentTypes: ph.list(ph.ref(DocumentTypeItem, { required: true }), {
      required: true,
      description:
        "Document types this processor subscribes to. Each entry has a stable id so it can be removed individually.",
    }),
    status: ph.ref(StatusType, {
      required: true,
      description:
        "Lifecycle status. While DRAFT the processor definition is editable and codegen is skipped; switching to CONFIRMED triggers scaffold generation.",
    }),
    processorApps: ph.list(ph.String({ required: true }), {
      required: true,
      description:
        "Drive-app names this processor is attached to. The processor runs in the context of each listed app.",
    }),
  },
});

export const SetProcessorNameInput = ph.input("SetProcessorNameInput", {
  fields: { name: ph.String({ required: true }) },
});

export const SetProcessorTypeInput = ph.input("SetProcessorTypeInput", {
  fields: { type: ph.String({ required: true }) },
});

export const AddDocumentTypeInput = ph.input("AddDocumentTypeInput", {
  fields: {
    id: ph.OID({ required: true }),
    documentType: ph.String({ required: true }),
  },
});

export const RemoveDocumentTypeInput = ph.input("RemoveDocumentTypeInput", {
  fields: { id: ph.OID({ required: true }) },
});

export const AddProcessorAppInput = ph.input("AddProcessorAppInput", {
  fields: { processorApp: ph.String({ required: true }) },
});

export const RemoveProcessorAppInput = ph.input("RemoveProcessorAppInput", {
  fields: { processorApp: ph.String({ required: true }) },
});

export const SetProcessorStatusInput = ph.input("SetProcessorStatusInput", {
  fields: { status: ph.ref(StatusType, { required: true }) },
});

export const processorModuleModel = defineDocumentModel({
  id: "powerhouse/processor",
  name: "Processor Module",
  description:
    "Declares a processor (a server-side function that reacts to document operations to build read models, send notifications, sync to external systems, etc.) shipped by a Vetra Reactor Package. Create one Processor Module document per processor: pick the processor type, list the document types it subscribes to, attach it to any drive apps that should run it, and mark it CONFIRMED to trigger codegen of the processor scaffold under `processors/`.",
  extension: ".processor",
  version: 1,
  author: { name: "Powerhouse", website: "https://powerhouse.inc" },

  scopes: {
    global: {
      schema: ProcessorModuleState,
      initialValue: {
        name: "",
        type: "",
        documentTypes: [],
        status: "DRAFT",
        processorApps: [],
      },
    },
  },
});
