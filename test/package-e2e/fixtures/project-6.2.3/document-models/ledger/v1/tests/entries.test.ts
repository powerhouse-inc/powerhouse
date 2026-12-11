import { generateMock } from "document-model/mock";
import {
  addEntry,
  AddEntryInputSchema,
  isLedgerDocument,
  reducer,
  removeEntry,
  RemoveEntryInputSchema,
  utils,
} from "document-models/ledger/v1";
import { describe, expect, it } from "vitest";

describe("EntriesOperations", () => {
  it("should handle addEntry operation", () => {
    const document = utils.createDocument();
    const input = generateMock(AddEntryInputSchema());

    const updatedDocument = reducer(document, addEntry(input));

    expect(isLedgerDocument(updatedDocument)).toBe(true);
    expect(updatedDocument.operations.global).toHaveLength(1);
    expect(updatedDocument.operations.global[0].action.type).toBe("ADD_ENTRY");
    expect(updatedDocument.operations.global[0].action.input).toStrictEqual(
      input,
    );
    expect(updatedDocument.operations.global[0].index).toEqual(0);
  });

  it("should handle removeEntry operation", () => {
    const document = utils.createDocument();
    const input = generateMock(RemoveEntryInputSchema());

    const updatedDocument = reducer(document, removeEntry(input));

    expect(isLedgerDocument(updatedDocument)).toBe(true);
    expect(updatedDocument.operations.global).toHaveLength(1);
    expect(updatedDocument.operations.global[0].action.type).toBe(
      "REMOVE_ENTRY",
    );
    expect(updatedDocument.operations.global[0].action.input).toStrictEqual(
      input,
    );
    expect(updatedDocument.operations.global[0].index).toEqual(0);
  });
});
