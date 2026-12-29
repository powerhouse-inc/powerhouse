import { describe, expect, it } from "vitest";
import { Connection } from "../../index.js";

const { documentModel, utils } = Connection;

describe("Connection v1", () => {
  it("creates a version 1 connection with no connector", () => {
    const document = utils.createDocument();
    expect(document.header.documentType).toBe("powerhouse/connection");
    expect(document.state.document.version).toBe(1);
    expect(document.state.global).toStrictEqual({
      name: "",
      connectorId: "",
      authType: "NONE",
      config: {},
      secretRefs: [],
      status: "UNCONFIGURED",
      lastCheckedAt: null,
      lastError: null,
      accountLabel: null,
    });
    expect(utils.isDocumentOfType(document)).toBe(true);
    expect(utils.isStateOfType(document.state)).toBe(true);
  });

  it("keeps the operation types stored documents hold", () => {
    const types = documentModel.global.specifications
      .at(-1)
      ?.modules.flatMap((module) => module.operations.map(({ name }) => name))
      .sort();
    expect(types).toEqual([
      "RECORD_CHECK_RESULT",
      "REMOVE_CONFIG_VALUE",
      "REMOVE_SECRET_REF",
      "SET_ACCOUNT_LABEL",
      "SET_CONFIG",
      "SET_CONFIG_VALUE",
      "SET_CONNECTION_NAME",
      "SET_CONNECTOR",
      "SET_SECRET_REF",
    ]);
  });

  it("refuses a document of another type", () => {
    const document = utils.createDocument();
    document.header.documentType = "powerhouse/workflow";
    expect(utils.isDocumentOfType(document)).toBe(false);
    expect(() => utils.assertIsDocumentOfType(document)).toThrow();
  });

  it("refuses a state without the connection fields", () => {
    const document = utils.createDocument();
    const state = { ...document.state, global: { notWhat: "you want" } };
    expect(utils.isStateOfType(state)).toBe(false);
    expect(() => utils.assertIsStateOfType(state)).toThrow();
  });
});
