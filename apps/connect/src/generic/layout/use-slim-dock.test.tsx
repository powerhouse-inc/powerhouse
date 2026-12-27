// @vitest-environment happy-dom

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSlimDock } from "./use-slim-dock.js";

let now = 0;
let box: HTMLElement;

beforeEach(() => {
  now = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  box = document.createElement("div");
  Object.defineProperties(box, {
    scrollHeight: { value: 2000 },
    clientHeight: { value: 500 },
    scrollTop: { value: 0, writable: true },
  });
  document.body.append(box);
});
afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

/** Scrolls long after the last change, unless `soon`. */
function scrollTo(top: number, soon = false) {
  if (!soon) now += 1000;
  act(() => {
    box.scrollTop = top;
    box.dispatchEvent(new Event("scroll"));
  });
}
const mount = (enabled = true) =>
  renderHook(({ page }) => useSlimDock(enabled, page), {
    initialProps: { page: "a" },
  });

describe("useSlimDock", () => {
  it("makes room on the way down and is back on the way up", () => {
    const { result } = mount();
    scrollTo(200);
    expect(result.current[0]).toBe(true);
    scrollTo(100);
    expect(result.current[0]).toBe(false);
  });

  it("ignores a resting finger, its own change of size, and the bounce at the end", () => {
    const { result } = mount();
    scrollTo(5);
    expect(result.current[0]).toBe(false);
    scrollTo(1510);
    expect(result.current[0]).toBe(true);
    scrollTo(1400, true);
    expect(result.current[0]).toBe(true);
    scrollTo(1520);
    scrollTo(1500);
    expect(result.current[0]).toBe(true);
  });

  it("is back when tapped and on another page", () => {
    const { result, rerender } = mount();
    scrollTo(200);
    act(() => result.current[1]());
    expect(result.current[0]).toBe(false);
    scrollTo(400);
    expect(result.current[0]).toBe(true);
    rerender({ page: "b" });
    expect(result.current[0]).toBe(false);
  });

  it("does nothing without a dock, and when the dock itself scrolls", () => {
    const off = mount(false);
    scrollTo(200);
    expect(off.result.current[0]).toBe(false);
    box.dataset.connectSidebar = "";
    const on = mount();
    scrollTo(400);
    expect(on.result.current[0]).toBe(false);
  });
});
