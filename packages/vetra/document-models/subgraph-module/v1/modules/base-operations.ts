import {
  SetSubgraphNameInput,
  SetSubgraphStatusInput,
  subgraphModuleModel,
} from "../definition.js";

export const subgraphModuleBaseOperations = subgraphModuleModel.module(
  "base_operations",
  {
    description: "Set the subgraph's identity and lifecycle status.",
    operations: (scopes) => ({
      setSubgraphName: scopes.global({
        description:
          "Set the display name of the subgraph. Also determines the generated folder under `subgraphs/` and the route segment Switchboard mounts it at.",
        input: SetSubgraphNameInput,
        reduce(state, input) {
          const trimmedName = input.name.trim();
          if (trimmedName === "") {
            throw new Error("Subgraph name cannot be empty");
          }
          state.name = trimmedName;
        },
      }),
      setSubgraphStatus: scopes.global({
        description:
          "Move the subgraph between DRAFT and CONFIRMED. Codegen only runs once the status is CONFIRMED.",
        input: SetSubgraphStatusInput,
        reduce(state, input) {
          state.status = input.status;
        },
      }),
    }),
  },
);
