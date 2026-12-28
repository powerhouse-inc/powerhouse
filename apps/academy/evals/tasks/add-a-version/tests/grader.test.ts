// Hidden grader: test.sh copies it into the project and runs it with the
// project's Vitest. It takes the Reading List versions and upgrade manifest
// that the project's package hands a host (`documentModels` and
// `upgradeManifests` in index.ts), creates a version 1 list, and upgrades it
// to version 2 as the reactor does: the manifest's transitions through
// applyUpgradeDocumentAction (document-action-handler.ts in the reactor).
import type { Action, PHDocument, UpgradeManifest } from "document-model";
import {
  applyUpgradeDocumentAction,
  computeUpgradeTransitions,
  upgradeDocumentAction,
} from "document-model";
import { describe, expect, it } from "vitest";
import { documentModels, upgradeManifests } from "../index.js";
import { expectBookYear } from "./grader-kit/book-year.js";
import { apply, operationErrors } from "./grader-kit/model.js";

const DOCUMENT_TYPE = "project/reading-list";

type Module = {
  version: number;
  reducer: (document: PHDocument, action: Action) => PHDocument;
  actions: Record<string, (input: unknown) => Action>;
  utils: { createDocument: () => PHDocument };
  documentModel: (typeof documentModels)[number]["documentModel"];
};

const versions = (documentModels as unknown as Module[]).filter(
  (module) => module.documentModel.global.id === DOCUMENT_TYPE,
);
const at = (version: number) => {
  const module = versions.find((candidate) => candidate.version === version);
  if (!module) throw new Error(`no Reading List version ${version}`);
  return module;
};
const manifest = (
  upgradeManifests as UpgradeManifest<readonly number[]>[]
).find((candidate) => candidate.documentType === DOCUMENT_TYPE);

const books = (document: PHDocument) =>
  (document.state as unknown as { global: { books: unknown[] } }).global.books;

function upgrade(document: PHDocument, toVersion: number): PHDocument {
  const fromVersion = document.state.document.version;
  const action = upgradeDocumentAction({
    documentId: document.header.id,
    model: DOCUMENT_TYPE,
    fromVersion,
    toVersion,
  });
  return applyUpgradeDocumentAction(
    structuredClone(document),
    action as Parameters<typeof applyUpgradeDocumentAction>[1],
    computeUpgradeTransitions(manifest, fromVersion, toVersion),
  );
}

describe("version 2 of the reading list", () => {
  it("exports both versions and the upgrade manifest", () => {
    const registered = new Set(versions.map((module) => module.version));
    expect([...registered].sort()).toEqual([1, 2]);
    expect(manifest?.latestVersion).toBe(2);
    expect(manifest?.supportedVersions).toEqual([1, 2]);
  });

  it("starts new lists at version 2 with no books", () => {
    const document = at(2).utils.createDocument();
    expect(document.state.document.version).toBe(2);
    expect(document.state.global).toStrictEqual({ books: [] });
  });

  it("leaves version 1 as it was", () => {
    const v1 = at(1);
    const document = apply(v1, [
      v1.actions.addBook({
        id: "dune",
        title: "Dune",
        author: "Frank Herbert",
      }),
    ]);
    expect(operationErrors(document)).toEqual([null]);
    expect(books(document)).toStrictEqual([
      { id: "dune", title: "Dune", author: "Frank Herbert" },
    ]);
  });

  it("declares Int! on the book and on the ADD_BOOK input", () => {
    expectBookYear(at(2).documentModel.global, 2, "Int!");
  });

  it("requires a year in ADD_BOOK and stores it", () => {
    const v2 = at(2);
    expect(() =>
      v2.actions.addBook({
        id: "dune",
        title: "Dune",
        author: "Frank Herbert",
      }),
    ).toThrow();
    const document = apply(v2, [
      v2.actions.addBook({
        id: "dune",
        title: "Dune",
        author: "Frank Herbert",
        year: 1965,
      }),
    ]);
    expect(operationErrors(document)).toEqual([null]);
    expect(books(document)).toStrictEqual([
      { id: "dune", title: "Dune", author: "Frank Herbert", year: 1965 },
    ]);
  });

  it("upgrades a version 1 list, giving each book it holds the year 0", () => {
    const v1 = at(1);
    const v2 = at(2);
    const listed = apply(v1, [
      v1.actions.addBook({
        id: "dune",
        title: "Dune",
        author: "Frank Herbert",
      }),
      v1.actions.addBook({ id: "emma", title: "Emma", author: "Jane Austen" }),
    ]);
    const upgraded = upgrade(listed, 2);
    expect(upgraded.state.document.version).toBe(2);
    expect(books(upgraded)).toStrictEqual([
      { id: "dune", title: "Dune", author: "Frank Herbert", year: 0 },
      { id: "emma", title: "Emma", author: "Jane Austen", year: 0 },
    ]);

    const added = v2.reducer(
      upgraded,
      v2.actions.addBook({
        id: "ubik",
        title: "Ubik",
        author: "Philip K. Dick",
        year: 1969,
      }),
    );
    expect(operationErrors(added)).toEqual([null, null, null]);
    expect(books(added)).toStrictEqual([
      { id: "dune", title: "Dune", author: "Frank Herbert", year: 0 },
      { id: "emma", title: "Emma", author: "Jane Austen", year: 0 },
      { id: "ubik", title: "Ubik", author: "Philip K. Dick", year: 1969 },
    ]);
  });
});
