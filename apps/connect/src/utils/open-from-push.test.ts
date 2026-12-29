// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { initOpenFromPush } from "./open-from-push.js";

let worker: EventTarget;
beforeEach(() => {
  worker = new EventTarget();
  vi.stubGlobal("navigator", { serviceWorker: worker });
});
afterEach(() => vi.unstubAllGlobals());

const send = (data: unknown) =>
  worker.dispatchEvent(new MessageEvent("message", { data }));
const here = (path: string) => new URL(path, window.location.origin).href;

it("goes to the clicked notification's page, with its search params", () => {
  const navigate = vi.fn();
  initOpenFromPush(navigate);
  send({ type: "PH_OPEN_PATH", url: here("/d/chat?channel=c1#m1") });
  expect(navigate).toHaveBeenCalledExactlyOnceWith("/d/chat?channel=c1#m1");
});

it("ignores other sites, other messages and nonsense", () => {
  const navigate = vi.fn();
  initOpenFromPush(navigate);
  send({ type: "PH_OPEN_PATH", url: "https://evil.example/d/chat" });
  send({ type: "PH_OPEN_PATH", url: "http://[" });
  send({ type: "PH_OPEN_PATH" });
  send({ type: "SOMETHING", url: here("/d/chat") });
  send(null);
  expect(navigate).not.toHaveBeenCalled();
});

it("stops listening, and does nothing without service workers", () => {
  const navigate = vi.fn();
  initOpenFromPush(navigate)();
  send({ type: "PH_OPEN_PATH", url: here("/d/chat") });
  expect(navigate).not.toHaveBeenCalled();
  vi.stubGlobal("navigator", {});
  expect(() => initOpenFromPush(navigate)()).not.toThrow();
});
