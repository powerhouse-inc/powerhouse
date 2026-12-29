import { describe, expect, it } from "vitest";
import {
  driveCreateDocument,
  driveDocumentReducer,
  setDriveName,
} from "../../index.js";
import type {
  DocumentOperations,
  Operation,
} from "../../../document-model/operations.js";
import type { ReplayDocumentOptions } from "../../../document-model/types.js";
import { replayDocumentVersioned } from "../../../document-model/versioned-replay.js";

const created = driveCreateDocument();
const named = driveDocumentReducer(created, setDriveName({ name: "Reports" }));

function documentRow(
  index: number,
  type: string,
  input: object = {},
  extra: Partial<Operation> = {},
): Operation {
  const timestampUtcMs = new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString();
  return {
    id: `operation-${index}`,
    index,
    skip: 0,
    hash: "",
    timestampUtcMs,
    action: {
      id: `action-${index}`,
      type,
      scope: "document",
      timestampUtcMs,
      input,
    },
    ...extra,
  };
}

const addChild = (
  index: number,
  targetId: string,
  extra?: Partial<Operation>,
) =>
  documentRow(
    index,
    "ADD_RELATIONSHIP",
    {
      sourceId: created.header.id,
      targetId,
      relationshipType: "drive/child",
    },
    extra,
  );

/** Replays a drive with these rows after the two that create it. */
function replay(rows: readonly Operation[], options?: ReplayDocumentOptions) {
  const operations: DocumentOperations = {
    ...named.operations,
    document: [
      documentRow(0, "CREATE_DOCUMENT", { model: created.header.documentType }),
      documentRow(1, "UPGRADE_DOCUMENT", {
        fromVersion: 0,
        toVersion: 1,
        initialState: created.state,
      }),
      ...rows,
    ],
  };
  return replayDocumentVersioned(
    created.initialState,
    operations,
    { reducers: { 1: driveDocumentReducer as never } },
    { ...created.header, revision: {} },
    undefined,
    options,
  );
}

describe("replaying `document` rows that only a reducer handles", () => {
  it("keeps every row and the state", () => {
    const { state, operations, header } = replay([
      addChild(2, "a"),
      addChild(3, "b"),
    ]);
    expect(state).toStrictEqual(named.state);
    expect(operations.document).toHaveLength(4);
    expect(header.revision).toEqual({ document: 4, global: 1 });
  });

  it.each([
    ["denied", addChild(3, "b", { deniedReason: "no grant" })],
    [
      "a deletion",
      documentRow(3, "DELETE_DOCUMENT", { documentId: created.header.id }),
    ],
  ])("counts a last row that is %s in the revision", (_, last) => {
    const { header } = replay([addChild(2, "a"), last]);
    expect(header.revision.document).toBe(4);
  });

  it("refuses a gap between the rows unless skipIndexValidation", () => {
    const rows = [addChild(2, "a"), addChild(4, "b")];
    expect(() => replay(rows)).toThrow("Missing operations");
    expect(
      replay(rows, { skipIndexValidation: true }).operations.document,
    ).toHaveLength(4);
  });
});
