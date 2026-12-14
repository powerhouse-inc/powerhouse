import { describe, expect, it } from "vitest";
import { statusOf } from "../../index.js";
import {
  actions,
  created,
  IMG10,
  IMG11,
  lastError,
  run,
  running10,
  T,
  T2,
} from "./helpers.js";

const {
  beginRollout,
  dumpDone,
  rolloutSucceeded,
  rolloutFailed,
  revertSucceeded,
  revertFailed,
  resumeFollowing,
  setWaitingFor,
  syncPending,
  syncSucceeded,
  syncFailed,
  setStopped,
  markRemoving,
} = actions;
const to11 = (withDump: boolean) =>
  beginRollout({ version: "1.1.0", image: IMG11, withDump, at: T2 });

describe("Environment: rollouts", () => {
  it("a rollout: begin with a dump, dump done, succeeded", () => {
    const begun = run(
      created,
      setWaitingFor({ text: "the image of 1.1.0 is not in Harbor yet" }),
      beginRollout({ version: "1.1.0", image: IMG11, withDump: true, at: T }),
    );
    expect(begun.state.global.rollout).toMatchObject({
      phase: "DUMPING",
      phaseSince: T,
      target: { version: "1.1.0", image: IMG11 },
      waitingFor: null,
    });
    const d = run(
      created,
      beginRollout({ version: "1.1.0", image: IMG11, withDump: true, at: T }),
      dumpDone({ at: T }),
      rolloutSucceeded({ at: T2 }),
    );
    expect(d.state.global.rollout).toMatchObject({
      phase: "IDLE",
      phaseSince: T2,
      running: { version: "1.1.0", image: IMG11 },
      target: null,
      failed: null,
    });
  });

  it("refuses a version or an image that could not be one", () => {
    expect(
      lastError(
        run(
          created,
          beginRollout({
            version: "latest",
            image: IMG11,
            withDump: false,
            at: T,
          }),
        ),
      ),
    ).toMatch(/version/);
    expect(
      lastError(
        run(
          created,
          beginRollout({
            version: "1.1.0",
            image: "cr.x/a b:1",
            withDump: false,
            at: T,
          }),
        ),
      ),
    ).toMatch(/image/);
  });

  it("a failed rollout goes back to what ran, remembers what failed, and stops following", () => {
    const d = run(
      ...running10,
      to11(false),
      rolloutFailed({ message: "did not become healthy", at: T2 }),
    );
    expect(d.state.global.rollout).toMatchObject({
      phase: "REVERTING",
      running: { version: "1.0.0" },
      target: { version: "1.0.0", image: IMG10 },
      failed: { version: "1.1.0", message: "did not become healthy", at: T2 },
      followPaused: true,
    });
    const back = run(
      ...running10,
      to11(false),
      rolloutFailed({ message: "did not become healthy", at: T2 }),
      revertSucceeded({ at: T2 }),
    );
    expect(back.state.global.rollout).toMatchObject({
      phase: "IDLE",
      running: { version: "1.0.0" },
      target: null,
      failed: { version: "1.1.0" },
      followPaused: true,
    });
    expect(statusOf(back.state.global)).toBe("RUNNING");
  });

  it("a dump that fails stops the rollout before anything changes", () => {
    const d = run(
      ...running10,
      to11(true),
      rolloutFailed({ message: "the dump did not finish", at: T2 }),
    );
    expect(d.state.global.rollout).toMatchObject({
      phase: "IDLE",
      running: { version: "1.0.0" },
      target: null,
      failed: { version: "1.1.0", message: "the dump did not finish" },
      followPaused: true,
    });
  });

  it("the first rollout of an environment that fails has nothing to go back to", () => {
    const d = run(
      created,
      beginRollout({ version: "1.0.0", image: IMG10, withDump: false, at: T }),
      rolloutFailed({ message: "did not start", at: T2 }),
    );
    expect(d.state.global.rollout).toMatchObject({
      phase: "IDLE",
      running: null,
      target: null,
      failed: { version: "1.0.0" },
    });
    expect(statusOf(d.state.global)).toBe("FAILED");
  });

  it("going back can fail too, and says so", () => {
    const d = run(
      ...running10,
      to11(false),
      rolloutFailed({ message: "did not become healthy", at: T2 }),
      revertFailed({ message: "1.0.0 did not come back", at: T2 }),
    );
    expect(d.state.global.rollout).toMatchObject({
      phase: "IDLE",
      target: null,
      failed: {
        version: "1.1.0",
        message:
          "did not become healthy; going back failed too: 1.0.0 did not come back",
      },
    });
  });

  it("does not begin a rollout while one is under way", () => {
    expect(lastError(run(...running10, to11(false), to11(false)))).toMatch(
      /under way/,
    );
  });

  it("refuses a step that does not follow the one before", () => {
    expect(lastError(run(created, dumpDone({ at: T })))).toMatch(/no dump/);
    expect(lastError(run(created, rolloutSucceeded({ at: T })))).toMatch(
      /nothing is being rolled out/,
    );
    expect(
      lastError(run(created, rolloutFailed({ message: "x", at: T }))),
    ).toMatch(/nothing is being rolled out/);
    expect(lastError(run(created, revertSucceeded({ at: T })))).toMatch(
      /not going back/,
    );
    expect(
      lastError(run(created, revertFailed({ message: "x", at: T }))),
    ).toMatch(/not going back/);
    expect(
      lastError(run(...running10, to11(true), rolloutSucceeded({ at: T }))),
    ).toMatch(/nothing is being rolled out/);
  });

  it("a success clears the failure, and following is resumed on request", () => {
    const d = run(
      ...running10,
      to11(false),
      rolloutFailed({ message: "no", at: T2 }),
      revertSucceeded({ at: T2 }),
      resumeFollowing(),
      to11(false),
      rolloutSucceeded({ at: T2 }),
    );
    expect(d.state.global.rollout).toMatchObject({
      phase: "IDLE",
      running: { version: "1.1.0" },
      failed: null,
      followPaused: false,
    });
  });

  it("says what it is waiting for, and stops saying it", () => {
    expect(
      run(
        created,
        setWaitingFor({ text: "the image of 1.1.0 is not in Harbor yet" }),
      ).state.global.rollout.waitingFor,
    ).toBe("the image of 1.1.0 is not in Harbor yet");
    expect(
      run(created, setWaitingFor({ text: "x" }), setWaitingFor({ text: null }))
        .state.global.rollout.waitingFor,
    ).toBeNull();
    expect(
      run(created, setWaitingFor({ text: "y".repeat(900) })).state.global
        .rollout.waitingFor,
    ).toHaveLength(500);
  });

  it("statusOf", () => {
    const first = beginRollout({
      version: "1.0.0",
      image: IMG10,
      withDump: false,
      at: T,
    });
    expect(statusOf(run(created).state.global)).toBe("CREATING");
    expect(statusOf(run(created, first).state.global)).toBe("CREATING");
    expect(statusOf(run(...running10).state.global)).toBe("RUNNING");
    expect(statusOf(run(...running10, to11(true)).state.global)).toBe(
      "UPDATING",
    );
    expect(
      statusOf(
        run(created, first, rolloutFailed({ message: "x", at: T })).state
          .global,
      ),
    ).toBe("FAILED");
    expect(
      statusOf(run(...running10, setStopped({ stopped: true })).state.global),
    ).toBe("STOPPED");
    expect(
      statusOf(
        run(...running10, setStopped({ stopped: true }), markRemoving()).state
          .global,
      ),
    ).toBe("REMOVING");
  });
});

describe("Environment: has the git repository caught up", () => {
  it("waits from the first change that was not written", () => {
    const d = run(
      created,
      syncSucceeded({ at: T }),
      syncPending({ at: T2 }),
      syncPending({ at: "2026-11-18T11:00:00.000Z" }),
    );
    expect(d.state.global.sync).toStrictEqual({
      pending: true,
      error: null,
      since: T2,
    });
  });

  it("is caught up after a write", () => {
    expect(
      run(created, syncSucceeded({ at: T2 })).state.global.sync,
    ).toStrictEqual({ pending: false, error: null, since: T2 });
  });

  it("keeps the reason a write failed, and since when it has been waiting", () => {
    const d = run(
      created,
      syncFailed({ error: "the repository cannot be reached", at: T2 }),
      syncFailed({ error: "e".repeat(900), at: "2026-11-18T11:00:00.000Z" }),
    );
    expect(d.state.global.sync.pending).toBe(true);
    expect(d.state.global.sync.since).toBe(T);
    expect(d.state.global.sync.error).toHaveLength(500);
    const after = run(
      created,
      syncSucceeded({ at: T }),
      syncFailed({ error: "down", at: T2 }),
    );
    expect(after.state.global.sync).toStrictEqual({
      pending: true,
      error: "down",
      since: T2,
    });
  });
});
