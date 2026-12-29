import { beforeEach } from "vitest";

// A missing deliverable can fail setup. Report that failure on each affected
// test, since a failed beforeAll would leave the suite's checks skipped.
export function prepareFixture(
  setup: () => void | Promise<void>,
  timeout: number,
) {
  let ready: Promise<void> | undefined;
  beforeEach(() => {
    ready ??= Promise.resolve().then(setup);
    return ready;
  }, timeout);
}
