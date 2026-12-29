import { describe, expect, it, vi } from "vitest";
import { createPickerState } from "../../src/wallet/rainbow/picker-state.js";

describe("createPickerState", () => {
  it("opens for its subscribers", () => {
    const state = createPickerState();
    const listener = vi.fn();
    state.subscribe(listener);
    state.open();
    expect(state.isOpen()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("cancels the pending login when the person closes it", async () => {
    const state = createPickerState();
    const pending = new Promise<void>((_resolve, reject) => {
      state.setPendingReject(reject);
    });
    state.open();
    state.cancel();
    await expect(pending).rejects.toThrow("Login cancelled by user");
    expect(state.isOpen()).toBe(false);
  });

  it("closes after a connection without cancelling anything", () => {
    const state = createPickerState();
    const reject = vi.fn();
    state.setPendingReject(reject);
    state.open();
    state.setPendingReject(null);
    state.dismiss();
    expect(reject).not.toHaveBeenCalled();
    expect(state.isOpen()).toBe(false);
  });

  it("stops notifying a listener that unsubscribed", () => {
    const state = createPickerState();
    const listener = vi.fn();
    const unsubscribe = state.subscribe(listener);
    unsubscribe();
    state.open();
    expect(listener).not.toHaveBeenCalled();
  });
});
