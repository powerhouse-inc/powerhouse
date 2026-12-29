import { describe, expect, it } from "vitest";
import { statusOf, type EnvironmentState } from "../../index.js";
import { actions, created, judge, run, T } from "./helpers.js";

const IMG10 = "cr.labs.example/acme-demo/cli:1.0.0";
const IMG11 = "cr.labs.example/acme-demo/cli:1.1.0";

const running10 = [
  created,
  actions.beginRollout({
    version: "1.0.0",
    image: IMG10,
    withDump: false,
    at: T,
  }),
  actions.rolloutSucceeded({ at: T }),
];

/** The state of a version 2 document after the actions, as `EnvironmentState`. */
function stateAfter(...steps: Parameters<typeof run>): EnvironmentState {
  return run(...steps).state.global;
}

describe("Environment v2: statusOf", () => {
  it("reads a version 2 state, with its verdicts and admission", () => {
    const state = stateAfter(...running10, judge({ admits: true }));
    expect(state.admitted).toBe(true);
    expect(state.verdicts).toHaveLength(1);
    expect(statusOf(state)).toBe("RUNNING");
  });

  it("says how a version 2 environment is doing, as for version 1", () => {
    expect(statusOf(stateAfter())).toBe("CREATING");
    expect(statusOf(stateAfter(created))).toBe("CREATING");
    expect(
      statusOf(
        stateAfter(
          ...running10,
          actions.beginRollout({
            version: "1.1.0",
            image: IMG11,
            withDump: false,
            at: T,
          }),
        ),
      ),
    ).toBe("UPDATING");
    expect(
      statusOf(
        stateAfter(
          created,
          actions.beginRollout({
            version: "1.0.0",
            image: IMG10,
            withDump: false,
            at: T,
          }),
          actions.rolloutFailed({ message: "crash", at: T }),
        ),
      ),
    ).toBe("FAILED");
    expect(
      statusOf(stateAfter(...running10, actions.setStopped({ stopped: true }))),
    ).toBe("STOPPED");
    expect(
      statusOf(
        stateAfter(
          ...running10,
          actions.setStopped({ stopped: true }),
          actions.markRemoving(),
        ),
      ),
    ).toBe("REMOVING");
  });
});
