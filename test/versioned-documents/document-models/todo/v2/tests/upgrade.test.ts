import {
  applyUpgradeDocumentAction,
  computeUpgradeTransitions,
  createZip,
  type DocumentOf,
  type UpgradeDocumentAction,
} from "document-model";
import { describe, expect, it } from "vitest";
import { TodoV1, TodoV2, todoUpgradeManifest } from "../../index.js";

describe("upgrading Todo from version 1 to 2", () => {
  it("loads a history that crosses the upgrade as a version 2 document", async () => {
    let v1 = TodoV1.utils.createDocument();
    v1 = TodoV1.reducer(
      v1,
      TodoV1.actions.addTodo({ id: "a", title: "Buy milk", completed: false }),
    );
    v1 = TodoV1.reducer(
      v1,
      TodoV1.actions.addTodo({ id: "b", title: "Bake", completed: true }),
    );

    const timestampUtcMs = new Date(1700000002000).toISOString();
    const upgrade: UpgradeDocumentAction = {
      id: crypto.randomUUID(),
      type: "UPGRADE_DOCUMENT",
      scope: "document",
      timestampUtcMs,
      input: {
        model: "test/todo",
        fromVersion: 1,
        toVersion: 2,
        documentId: v1.header.id,
        revision: Object.fromEntries(
          Object.entries(v1.operations).map(([scope, operations]) => [
            scope,
            (operations.at(-1)?.index ?? -1) + 1,
          ]),
        ),
      },
    };
    const upgraded = applyUpgradeDocumentAction(
      v1,
      upgrade,
      computeUpgradeTransitions(todoUpgradeManifest, 1, 2),
    ) as DocumentOf<typeof TodoV2>;
    expect(upgraded.state.document.version).toBe(2);
    expect(upgraded.state.global).toStrictEqual({
      todos: [
        { id: "a", title: "Buy milk", completed: false },
        { id: "b", title: "Bake", completed: true },
      ],
      title: "",
    });
    expect(upgraded.initialState.global).toStrictEqual({
      todos: [],
      title: "",
    });
    const documentScope = upgraded.operations.document;
    let v2: DocumentOf<typeof TodoV2> = {
      ...upgraded,
      operations: {
        ...upgraded.operations,
        document: [
          ...documentScope,
          {
            id: crypto.randomUUID(),
            index: (documentScope.at(-1)?.index ?? -1) + 1,
            skip: 0,
            timestampUtcMs,
            hash: "",
            action: upgrade,
          },
        ],
      },
    };
    v2 = TodoV2.reducer(v2, TodoV2.actions.editTitle({ title: "Groceries" }));

    const loaded = await TodoV2.utils.loadFromInput(await createZip(v2));

    expect(loaded.header.id).toBe(v2.header.id);
    expect(loaded.header.documentType).toBe("test/todo");
    expect(loaded.state.document.version).toBe(2);
    expect(loaded.state.global).toStrictEqual({
      todos: [
        { id: "a", title: "Buy milk", completed: false },
        { id: "b", title: "Bake", completed: true },
      ],
      title: "Groceries",
    });
    expect(loaded.initialState.global).toStrictEqual({ todos: [], title: "" });
  });
});
