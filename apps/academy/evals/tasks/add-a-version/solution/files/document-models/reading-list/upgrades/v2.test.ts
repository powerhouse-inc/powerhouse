import {
  applyUpgradeDocumentAction,
  computeUpgradeTransitions,
  upgradeDocumentAction,
  type DocumentOf,
  type UpgradeDocumentAction,
} from "document-model";
import { describe, expect, it } from "vitest";
import {
  ReadingListV1,
  type ReadingListV2,
  readingListUpgradeManifest,
} from "../index.js";

describe("the upgrade to version 2", () => {
  it("gives each book of a version 1 list the year 0", () => {
    const { actions, reducer, utils } = ReadingListV1;
    const document = reducer(
      utils.createDocument(),
      actions.addBook({ id: "dune", title: "Dune", author: "Frank Herbert" }),
    );
    const upgraded = applyUpgradeDocumentAction(
      document,
      upgradeDocumentAction({
        documentId: document.header.id,
        model: document.header.documentType,
        fromVersion: 1,
        toVersion: 2,
      }) as UpgradeDocumentAction,
      computeUpgradeTransitions(readingListUpgradeManifest, 1, 2),
    ) as DocumentOf<typeof ReadingListV2>;
    expect(upgraded.state.document.version).toBe(2);
    expect(upgraded.state.global).toStrictEqual({
      books: [{ id: "dune", title: "Dune", author: "Frank Herbert", year: 0 }],
    });
  });
});
