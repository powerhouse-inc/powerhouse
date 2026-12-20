import { describe, expect, it } from "vitest";
import { Workflow } from "../../index.js";

const { documentModel, utils } = Workflow;

describe("Workflow v1", () => {
  it("creates a version 1 draft with the default policy", () => {
    const document = utils.createDocument();
    expect(document.header.documentType).toBe("powerhouse/workflow");
    expect(document.state.document.version).toBe(1);
    expect(document.state.global).toStrictEqual({
      name: "",
      description: null,
      status: "DRAFT",
      version: 0,
      trigger: null,
      steps: [],
      edges: [],
      variables: [],
      policy: {
        concurrency: "QUEUE",
        maxParallelRuns: null,
        runTimeoutSeconds: 3600,
        maxSuspensionDays: 30,
        defaultRetry: {
          maxAttempts: 1,
          backoff: "FIXED",
          initialDelaySeconds: 5,
          maxDelaySeconds: 300,
          retryOn: [],
        },
        onFailure: "PARK",
        retainRunsDays: 30,
        journalAsDocument: false,
      },
      published: null,
      lastRunAt: null,
      lastRunStatus: null,
      managedBy: null,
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
      "ADD_EDGE",
      "ADD_STEP",
      "CLEAR_TRIGGER",
      "PUBLISH_WORKFLOW",
      "REMOVE_EDGE",
      "REMOVE_STEP",
      "REMOVE_VARIABLE",
      "REVERT_TO_PUBLISHED",
      "SET_LAST_RUN",
      "SET_LAST_TEST",
      "SET_MANAGED_BY",
      "SET_POLICY",
      "SET_STEP_CONFIG",
      "SET_TRIGGER",
      "SET_TRIGGER_CONFIG",
      "SET_TRIGGER_CONNECTION",
      "SET_TRIGGER_PIECE_VERSION",
      "SET_VARIABLE",
      "SET_WORKFLOW_DESCRIPTION",
      "SET_WORKFLOW_NAME",
      "SET_WORKFLOW_STATUS",
      "UPDATE_STEP",
    ]);
  });

  it("refuses a document of another type", () => {
    const document = utils.createDocument();
    document.header.documentType = "powerhouse/connection";
    expect(utils.isDocumentOfType(document)).toBe(false);
    expect(() => utils.assertIsDocumentOfType(document)).toThrow();
  });

  it("refuses a state without the workflow fields", () => {
    const document = utils.createDocument();
    const state = { ...document.state, global: { notWhat: "you want" } };
    expect(utils.isStateOfType(state)).toBe(false);
    expect(() => utils.assertIsStateOfType(state)).toThrow();
  });
});
