/**
 * This is a scaffold file meant for customization:
 * - change it by adding new tests or modifying the existing ones
 */
/**
 * This is a scaffold file meant for customization:
 * - change it by adding new tests or modifying the existing ones
 */

import {
  assertIsVetraPackageDocument,
  assertIsVetraPackageState,
  initialGlobalState,
  initialLocalState,
  isVetraPackageDocument,
  isVetraPackageState,
  utils,
  vetraPackageDocumentType,
} from "document-models/vetra-package/v2";
import { describe, expect, it } from "vitest";
import { ZodError } from "zod";

describe("VetraPackage Document Model", () => {
  it("should create a new VetraPackage document", () => {
    const document = utils.createDocument();

    expect(document).toBeDefined();
    expect(document.header.documentType).toBe(vetraPackageDocumentType);
  });

  it("should create a new VetraPackage document with a valid initial state", () => {
    const document = utils.createDocument();
    expect(document.state.global).toStrictEqual(initialGlobalState);
    expect(document.state.local).toStrictEqual(initialLocalState);
    expect(isVetraPackageDocument(document)).toBe(true);
    expect(isVetraPackageState(document.state)).toBe(true);
  });
  it("should reject a document that is not a VetraPackage document", () => {
    const wrongDocumentType = utils.createDocument();
    wrongDocumentType.header.documentType = "the-wrong-thing-1234";
    try {
      expect(assertIsVetraPackageDocument(wrongDocumentType)).toThrow();
      expect(isVetraPackageDocument(wrongDocumentType)).toBe(false);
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
    expect(isVetraPackageState(wrongState.state)).toBe(false);
    expect(assertIsVetraPackageState(wrongState.state)).toThrow();
    expect(isVetraPackageDocument(wrongState)).toBe(false);
    expect(assertIsVetraPackageDocument(wrongState)).toThrow();
  } catch (error) {
    expect(error).toBeInstanceOf(ZodError);
  }

  const wrongInitialState = utils.createDocument();
  // @ts-expect-error - we are testing the error case
  wrongInitialState.initialState.global = {
    ...{ notWhat: "you want" },
  };
  try {
    expect(isVetraPackageState(wrongInitialState.state)).toBe(false);
    expect(assertIsVetraPackageState(wrongInitialState.state)).toThrow();
    expect(isVetraPackageDocument(wrongInitialState)).toBe(false);
    expect(assertIsVetraPackageDocument(wrongInitialState)).toThrow();
  } catch (error) {
    expect(error).toBeInstanceOf(ZodError);
  }

  const missingIdInHeader = utils.createDocument();
  // @ts-expect-error - we are testing the error case
  delete missingIdInHeader.header.id;
  try {
    expect(isVetraPackageDocument(missingIdInHeader)).toBe(false);
    expect(assertIsVetraPackageDocument(missingIdInHeader)).toThrow();
  } catch (error) {
    expect(error).toBeInstanceOf(ZodError);
  }

  const missingNameInHeader = utils.createDocument();
  // @ts-expect-error - we are testing the error case
  delete missingNameInHeader.header.name;
  try {
    expect(isVetraPackageDocument(missingNameInHeader)).toBe(false);
    expect(assertIsVetraPackageDocument(missingNameInHeader)).toThrow();
  } catch (error) {
    expect(error).toBeInstanceOf(ZodError);
  }

  const missingCreatedAtUtcIsoInHeader = utils.createDocument();
  // @ts-expect-error - we are testing the error case
  delete missingCreatedAtUtcIsoInHeader.header.createdAtUtcIso;
  try {
    expect(isVetraPackageDocument(missingCreatedAtUtcIsoInHeader)).toBe(false);
    expect(
      assertIsVetraPackageDocument(missingCreatedAtUtcIsoInHeader),
    ).toThrow();
  } catch (error) {
    expect(error).toBeInstanceOf(ZodError);
  }

  const missingLastModifiedAtUtcIsoInHeader = utils.createDocument();
  // @ts-expect-error - we are testing the error case
  delete missingLastModifiedAtUtcIsoInHeader.header.lastModifiedAtUtcIso;
  try {
    expect(isVetraPackageDocument(missingLastModifiedAtUtcIsoInHeader)).toBe(
      false,
    );
    expect(
      assertIsVetraPackageDocument(missingLastModifiedAtUtcIsoInHeader),
    ).toThrow();
  } catch (error) {
    expect(error).toBeInstanceOf(ZodError);
  }
});
