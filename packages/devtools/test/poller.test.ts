// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Poller, type PollRun } from "../src/lib/poller.js";

describe("DevTools polling during a Studio restart", () => {
  let navigation: EventTarget;
  let poller: Poller;
  let visibility: DocumentVisibilityState;

  let paint: FrameRequestCallback | undefined;
  function renderFrame() {
    const callback = paint;
    paint = undefined;
    expect(callback).toBeDefined();
    callback?.(0);
  }

  function show(state: DocumentVisibilityState) {
    visibility = state;
    document.dispatchEvent(new Event("visibilitychange"));
  }
  function navigate(navigationType = "reload") {
    const event = Object.assign(new Event("navigate"), { navigationType });
    navigation.dispatchEvent(event);
  }
  function start(run: PollRun) {
    poller = new Poller(run);
    poller.start();
  }

  beforeEach(() => {
    vi.useFakeTimers();
    paint = undefined;
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      paint = callback;
      return 0;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {
      paint = undefined;
    });
    visibility = "visible";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(
      () => visibility,
    );
    navigation = new EventTarget();
    vi.stubGlobal("navigation", navigation);
  });
  afterEach(() => {
    poller.stop();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("waits through a slow reload and resumes on paint even without a completion event", async () => {
    const run = vi.fn(() => Promise.resolve(2000));
    start(run);
    await vi.advanceTimersByTimeAsync(1990);
    navigate();
    await vi.advanceTimersByTimeAsync(1999);
    expect(paint).toBeUndefined();
    await vi.advanceTimersByTimeAsync(4001);
    expect(run).toHaveBeenCalledTimes(1);
    renderFrame();
    expect(run).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(2000);
    renderFrame();
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("keeps a canceled reload paused in a hidden tab", async () => {
    const run = vi.fn(() => Promise.resolve(2000));
    start(run);
    await vi.advanceTimersByTimeAsync(1);
    navigate();
    await vi.advanceTimersByTimeAsync(2000);
    expect(paint).toBeDefined();
    show("hidden");
    expect(paint).toBeUndefined();
    navigation.dispatchEvent(new Event("navigateerror"));
    await vi.advanceTimersByTimeAsync(2500);
    expect(run).toHaveBeenCalledTimes(1);
    show("visible");
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("lets an in-flight read finish and cancels the next frame on stop", async () => {
    const run = vi.fn(() => Promise.resolve(2000));
    start(run);
    navigate();
    await vi.advanceTimersByTimeAsync(2000);
    expect(run).toHaveBeenCalledTimes(1);
    expect(paint).toBeDefined();
    poller.stop();
    expect(paint).toBeUndefined();
    show("visible");
    navigate();
    poller.start();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("keeps terminal results stopped after canceled navigation", async () => {
    const run = vi.fn(() => Promise.resolve(undefined));
    start(run);
    navigate();
    await vi.advanceTimersByTimeAsync(50);
    navigation.dispatchEvent(new Event("navigateerror"));
    show("visible");
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("keeps its existing schedule on a client-side route change", async () => {
    const run = vi.fn(() => Promise.resolve(2000));
    start(run);
    await vi.advanceTimersByTimeAsync(500);
    navigate("push");
    navigation.dispatchEvent(new Event("navigatesuccess"));
    await vi.advanceTimersByTimeAsync(1499);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    renderFrame();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("retains timed polling without the Navigation API", async () => {
    vi.stubGlobal("navigation", undefined);
    const run = vi.fn(() => Promise.resolve(2000));
    start(run);
    await vi.advanceTimersByTimeAsync(2000);
    expect(run).toHaveBeenCalledTimes(1);
    renderFrame();
    expect(run).toHaveBeenCalledTimes(2);
  });
});
