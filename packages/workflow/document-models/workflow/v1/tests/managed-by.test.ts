import { describe, expect, it } from "vitest";
import { Workflow } from "../../index.js";
import type { ActionOf, DocumentOf } from "document-model";

type WorkflowAction = ActionOf<typeof Workflow>;
type WorkflowDocument = DocumentOf<typeof Workflow>;

function apply(
  document: WorkflowDocument,
  ...actions: WorkflowAction[]
): WorkflowDocument {
  return actions.reduce(
    (current, action) => Workflow.reducer(current, action),
    document,
  );
}

describe("SET_MANAGED_BY", () => {
  it("starts unmanaged", () => {
    expect(Workflow.utils.createDocument().state.global.managedBy).toBeNull();
  });

  it("marks who keeps the workflow without making a draft edit, and clears it", () => {
    let doc = apply(
      Workflow.utils.createDocument(),
      Workflow.actions.setWorkflowName({ name: "Cal" }),
    );
    const version = doc.state.global.version;
    doc = apply(
      doc,
      Workflow.actions.setManagedBy({
        documentId: "integration-1",
        documentType: "sektar/integration",
        label: "Powerhouse - Google Calendar",
      }),
    );
    expect(doc.operations.global.at(-1)?.error).toBeFalsy();
    expect(doc.state.global.managedBy).toEqual({
      documentId: "integration-1",
      documentType: "sektar/integration",
      label: "Powerhouse - Google Calendar",
    });
    // Not an edit of the workflow: nothing to publish
    expect(doc.state.global.version).toBe(version);

    // Only the document: the rest reads as empty
    doc = apply(
      doc,
      Workflow.actions.setManagedBy({ documentId: "integration-2" }),
    );
    expect(doc.state.global.managedBy).toEqual({
      documentId: "integration-2",
      documentType: "",
      label: "",
    });

    doc = apply(doc, Workflow.actions.setManagedBy({}));
    expect(doc.state.global.managedBy).toBeNull();
  });
});
