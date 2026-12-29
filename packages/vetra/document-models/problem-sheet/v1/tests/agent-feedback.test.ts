import { ProblemSheetV1 } from "../../index.js";
import { describe, expect, it } from "vitest";

const { reducer, utils } = ProblemSheetV1;
const {
  addSuggestion,
  removeSuggestion,
  resolveSuggestion,
  setReadyForFeedback,
} = ProblemSheetV1.actions;

function failure(run: () => ReturnType<typeof reducer>): unknown {
  try {
    return run().operations.global.at(-1)?.error ?? null;
  } catch (e) {
    return e;
  }
}

const TS = "2026-05-28T10:00:00.000Z";

describe("Agent feedback operations", () => {
  it("sets the ready flag", () => {
    const doc = utils.createDocument();
    const next = reducer(doc, setReadyForFeedback({ ready: true }));
    expect(next.state.global.agentFeedback.readyForFeedback).toBe(true);
  });

  it("adds and resolves a suggestion", () => {
    let doc = utils.createDocument();
    doc = reducer(
      doc,
      addSuggestion({
        id: "g1",
        createdAt: TS,
        agent: "critic",
        content: "Verb is not telic.",
      }),
    );
    expect(doc.state.global.agentFeedback.suggestions).toHaveLength(1);
    expect(doc.state.global.agentFeedback.suggestions[0].resolution).toBeNull();

    doc = reducer(
      doc,
      resolveSuggestion({
        id: "g1",
        resolvedAt: TS,
        decision: "ACCEPTED",
        changeApplied: true,
      }),
    );
    expect(doc.state.global.agentFeedback.suggestions[0].resolution).toEqual({
      resolvedAt: TS,
      decision: "ACCEPTED",
      comment: null,
      changeApplied: true,
    });
  });

  it("rejects resolving an already-resolved suggestion", () => {
    let doc = utils.createDocument();
    doc = reducer(
      doc,
      addSuggestion({ id: "g1", createdAt: TS, agent: "critic", content: "x" }),
    );
    doc = reducer(
      doc,
      resolveSuggestion({
        id: "g1",
        resolvedAt: TS,
        decision: "DISMISSED",
        changeApplied: false,
      }),
    );
    expect(
      failure(() =>
        reducer(
          doc,
          resolveSuggestion({
            id: "g1",
            resolvedAt: TS,
            decision: "ACCEPTED",
            changeApplied: false,
          }),
        ),
      ),
    ).toBeTruthy();
  });

  it("rejects a duplicate suggestion id", () => {
    let doc = utils.createDocument();
    doc = reducer(
      doc,
      addSuggestion({ id: "g1", createdAt: TS, agent: "a", content: "x" }),
    );
    expect(
      failure(() =>
        reducer(
          doc,
          addSuggestion({ id: "g1", createdAt: TS, agent: "a", content: "y" }),
        ),
      ),
    ).toBeTruthy();
  });

  it("removes a suggestion", () => {
    let doc = utils.createDocument();
    doc = reducer(
      doc,
      addSuggestion({ id: "g1", createdAt: TS, agent: "a", content: "x" }),
    );
    doc = reducer(doc, removeSuggestion({ id: "g1" }));
    expect(doc.state.global.agentFeedback.suggestions).toHaveLength(0);
  });
});
