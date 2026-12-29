import { ph } from "document-model";
import { workflowModel, WorkflowStatus } from "../definition.js";
import { WorkflowNotPublishedError } from "../errors.js";

export const workflowWorkflow = workflowModel.module("workflow", {
  description: "Workflow identity and lifecycle status.",
  operations: ({ global }) => ({
    setWorkflowName: global({
      description: "Sets the workflow name.",
      input: { name: ph.String({ required: true }) },
      reduce(state, input) {
        state.name = input.name;
      },
    }),
    setWorkflowDescription: global({
      description: "Sets or clears the workflow description.",
      input: { description: ph.String() },
      reduce(state, input) {
        state.description = input.description || null;
      },
    }),
    setWorkflowStatus: global({
      description:
        "Sets the lifecycle status. The trigger supervisor watches this to create or tear down trigger instances.",
      input: { status: ph.ref(WorkflowStatus, { required: true }) },
      errors: [WorkflowNotPublishedError],
      reduce(state, input) {
        // Runs execute the published snapshot, so there must be one to run.
        if (input.status === "ENABLED" && !state.published) {
          throw new WorkflowNotPublishedError(
            "Publish the workflow before enabling it",
          );
        }
        state.status = input.status;
      },
    }),
    setManagedBy: global({
      description:
        "Marks the workflow as kept by another document (an app's integration), or clears that with no documentId. Not a draft edit: the version stays.",
      input: {
        documentId: ph.PHID({
          description: "The managing document; omit to clear",
        }),
        documentType: ph.String(),
        label: ph.String(),
      },
      reduce(state, input) {
        state.managedBy = input.documentId
          ? {
              documentId: input.documentId,
              documentType: input.documentType ?? "",
              label: input.label ?? "",
            }
          : null;
      },
    }),
  }),
});
