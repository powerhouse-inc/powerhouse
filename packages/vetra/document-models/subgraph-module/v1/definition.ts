/**
 * Version 1 of the Subgraph Module document model: its metadata, its state
 * types and its operations' inputs. Migrated from the stored specification by
 * ph migrate; with the modules, this file is now the model's source of truth.
 */
import { defineDocumentModel, ph } from "document-model";

export const StatusType = ph.enum("StatusType", {
  description:
    "Lifecycle status of a module definition.\n- DRAFT: still being edited; codegen does not run.\n- CONFIRMED: locked in; codegen produces the corresponding scaffold.",
  values: ["DRAFT", "CONFIRMED"],
});

export const SubgraphModuleState = ph.object("SubgraphModuleState", {
  description:
    "Configuration for a GraphQL subgraph contributed by the package. The subgraph\nis served by Switchboard and stitched into the unified Powerhouse API.",
  fields: {
    name: ph.String({
      required: true,
      description:
        "Display name of the subgraph. Also determines the generated folder name under `subgraphs/` and the route segment Switchboard mounts it at.",
    }),
    status: ph.ref(StatusType, {
      required: true,
      description:
        "Lifecycle status. While DRAFT the subgraph definition is editable and codegen is skipped; switching to CONFIRMED triggers scaffold generation.",
    }),
  },
});

export const SetSubgraphNameInput = ph.input("SetSubgraphNameInput", {
  fields: { name: ph.String({ required: true }) },
});

export const SetSubgraphStatusInput = ph.input("SetSubgraphStatusInput", {
  fields: { status: ph.ref(StatusType, { required: true }) },
});

export const subgraphModuleModel = defineDocumentModel({
  id: "powerhouse/subgraph",
  name: "Subgraph Module",
  description:
    "Declares a GraphQL subgraph (a slice of the Switchboard API contributed by the package) shipped by a Vetra Reactor Package. Create one Subgraph Module document per subgraph, then mark it CONFIRMED to trigger codegen of the subgraph scaffold under `subgraphs/` — the resolvers and schema you flesh out there are stitched into the Switchboard graph at runtime.",
  extension: ".subgraph",
  version: 1,
  author: { name: "Powerhouse", website: "https://powerhouse.inc" },

  scopes: {
    global: {
      schema: SubgraphModuleState,
      initialValue: {
        name: "",
        status: "DRAFT",
      },
    },
  },
});
