/**
 * This is a scaffold file meant for customization:
 * - change it by adding new tests or modifying the existing ones
 */
/**
 * This is a scaffold file meant for customization:
 * - change it by adding new tests or modifying the existing ones
 */

import {
  assertIsLedgerDocument,
  assertIsLedgerState,
  initialGlobalState,
  initialLocalState,
  isLedgerDocument,
  isLedgerState,
  ledgerDocumentType,
  utils,
} from "document-models/ledger/v1";
import { describe, expect, it } from "vitest";
import { ZodError } from "zod";

describe("Ledger Document Model", () => {
  it("should create a new Ledger document", () => {
    const document = utils.createDocument();

    expect(document).toBeDefined();
    expect(document.header.documentType).toBe(ledgerDocumentType);
  });

  it("should create a new Ledger document with a valid initial state", () => {
    const document = utils.createDocument();
    expect(document.state.global).toStrictEqual(initialGlobalState);
    expect(document.state.local).toStrictEqual(initialLocalState);
    expect(isLedgerDocument(document)).toBe(true);
    expect(isLedgerState(document.state)).toBe(true);
  });
  it("should reject a document that is not a Ledger document", () => {
    const wrongDocumentType = utils.createDocument();
    wrongDocumentType.header.documentType = "the-wrong-thing-1234";
    try {
      expect(assertIsLedgerDocument(wrongDocumentType)).toThrow();
      expect(isLedgerDocument(wrongDocumentType)).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(ZodError);
    }
  });
  const wrongState = utils.createDocument();
  // @ts-expect-error - we are testing the error case
  wrongState.state.global = {
    ...{ notWhat: "you want" },
  };
  try {
    expect(isLedgerState(wrongState.state)).toBe(false);
    expect(assertIsLedgerState(wrongState.state)).toThrow();
    expect(isLedgerDocument(wrongState)).toBe(false);
    expect(assertIsLedgerDocument(wrongState)).toThrow();
  } catch (error) {
    expect(error).toBeInstanceOf(ZodError);
  }

  const wrongInitialState = utils.createDocument();
  // @ts-expect-error - we are testing the error case
  wrongInitialState.initialState.global = {
    ...{ notWhat: "you want" },
  };
  try {
    expect(isLedgerState(wrongInitialState.state)).toBe(false);
    expect(assertIsLedgerState(wrongInitialState.state)).toThrow();
    expect(isLedgerDocument(wrongInitialState)).toBe(false);
    expect(assertIsLedgerDocument(wrongInitialState)).toThrow();
  } catch (error) {
    expect(error).toBeInstanceOf(ZodError);
  }

  const missingIdInHeader = utils.createDocument();
  // @ts-expect-error - we are testing the error case
  delete missingIdInHeader.header.id;
  try {
    expect(isLedgerDocument(missingIdInHeader)).toBe(false);
    expect(assertIsLedgerDocument(missingIdInHeader)).toThrow();
  } catch (error) {
    expect(error).toBeInstanceOf(ZodError);
  }

  const missingNameInHeader = utils.createDocument();
  // @ts-expect-error - we are testing the error case
  delete missingNameInHeader.header.name;
  try {
    expect(isLedgerDocument(missingNameInHeader)).toBe(false);
    expect(assertIsLedgerDocument(missingNameInHeader)).toThrow();
  } catch (error) {
    expect(error).toBeInstanceOf(ZodError);
  }

  const missingCreatedAtUtcIsoInHeader = utils.createDocument();
  // @ts-expect-error - we are testing the error case
  delete missingCreatedAtUtcIsoInHeader.header.createdAtUtcIso;
  try {
    expect(isLedgerDocument(missingCreatedAtUtcIsoInHeader)).toBe(false);
    expect(assertIsLedgerDocument(missingCreatedAtUtcIsoInHeader)).toThrow();
  } catch (error) {
    expect(error).toBeInstanceOf(ZodError);
  }

  const missingLastModifiedAtUtcIsoInHeader = utils.createDocument();
  // @ts-expect-error - we are testing the error case
  delete missingLastModifiedAtUtcIsoInHeader.header.lastModifiedAtUtcIso;
  try {
    expect(isLedgerDocument(missingLastModifiedAtUtcIsoInHeader)).toBe(false);
    expect(
      assertIsLedgerDocument(missingLastModifiedAtUtcIsoInHeader),
    ).toThrow();
  } catch (error) {
    expect(error).toBeInstanceOf(ZodError);
  }
});
