import { ph, type SourceOf } from "document-model";
import { type WorkflowEdge, workflowModel } from "../definition.js";
import {
  DuplicateEdgeIdError,
  EdgeCycleError,
  EdgeNotFoundError,
  EdgeSourceNotFoundError,
  EdgeTargetNotFoundError,
} from "../errors.js";

// True when `to` already reaches `from` via existing edges, i.e. the new
// from->to edge would close a cycle (mirrors the editor's acyclicTargets).
function wouldCycle(
  edges: readonly SourceOf<typeof WorkflowEdge>[],
  from: string,
  to: string,
): boolean {
  const seen = new Set<string>([to]);
  const queue = [to];
  while (queue.length > 0) {
    const current = queue.pop()!;
    if (current === from) return true;
    for (const edge of edges) {
      if (edge.from === current && !seen.has(edge.to)) {
        seen.add(edge.to);
        queue.push(edge.to);
      }
    }
  }
  return false;
}

export const workflowEdges = workflowModel.module("edges", {
  description: "Directed edges between steps (and from the trigger).",
  operations: ({ global }) => ({
    addEdge: global({
      description:
        "Adds an edge. The source may be a step or the trigger; the target must be a step.",
      input: {
        id: ph.OID({ required: true }),
        from: ph.OID({ required: true }),
        to: ph.OID({ required: true }),
        port: ph.String({ required: true }),
        condition: ph.String(),
      },
      errors: [
        DuplicateEdgeIdError,
        EdgeSourceNotFoundError,
        EdgeTargetNotFoundError,
        EdgeCycleError,
      ],
      reduce(state, input) {
        // Ports go unchecked: they are declared in descriptors, and a reducer has none.
        if (state.edges.some((edge) => edge.id === input.id)) {
          throw new DuplicateEdgeIdError("An edge with this id already exists");
        }
        const fromExists =
          state.steps.some((step) => step.id === input.from) ||
          state.trigger?.id === input.from;
        if (!fromExists) {
          throw new EdgeSourceNotFoundError(
            "Edge source step or trigger not found",
          );
        }
        if (!state.steps.some((step) => step.id === input.to)) {
          throw new EdgeTargetNotFoundError("Edge target step not found");
        }
        if (wouldCycle(state.edges, input.from, input.to)) {
          throw new EdgeCycleError(
            "Edge would create a cycle in the workflow graph",
          );
        }
        state.edges.push({
          id: input.id,
          from: input.from,
          to: input.to,
          port: input.port,
          condition: input.condition || null,
        });
        state.version += 1;
      },
    }),
    removeEdge: global({
      description: "Removes an edge.",
      input: { id: ph.OID({ required: true }) },
      errors: [EdgeNotFoundError],
      reduce(state, input) {
        const index = state.edges.findIndex((edge) => edge.id === input.id);
        if (index === -1) {
          throw new EdgeNotFoundError("Edge not found");
        }
        state.edges.splice(index, 1);
        state.version += 1;
      },
    }),
  }),
});
