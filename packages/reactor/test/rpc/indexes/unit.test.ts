import { expect, it, vi } from "vitest";
import { supportsModelIndexes } from "../../../src/indexes/types.js";
import { createReactorClientProxy } from "../../../src/rpc/client-proxy.js";
import { MessageRouter } from "../../../src/rpc/message-router.js";
import type { RpcMessage } from "../../../src/rpc/protocol.js";
import type { IRpcTransport } from "../../../src/rpc/transport.js";
import { Assignment } from "../../indexes/fixture.js";

const { byLabel } = Assignment.indexes;
const baseline = {
  results: [],
  partial: false,
  coverage: "eventual",
  nextCursor: null,
};

function fixture(post: IRpcTransport["post"]) {
  const router = new MessageRouter();
  let deliver: (message: RpcMessage) => void = () => {};
  router.attach({
    onMessage(listener) {
      deliver = listener;
      return () => {
        deliver = () => {};
      };
    },
    post,
    close() {},
  });
  const read = createReactorClientProxy(router).read;
  if (!supportsModelIndexes(read)) throw new Error("Missing indexes");
  return { read, router, deliver: (message: RpcMessage) => deliver(message) };
}

it("enforces a read deadline on a silent worker and cancels its operation", async () => {
  const messages: RpcMessage[] = [];
  const { read, router } = fixture((m) => {
    messages.push(m);
  });
  const pending = read.queryIndex(byLabel, { timeoutMs: 5 });
  const failed = expect(pending).rejects.toMatchObject({
    code: "INDEX_TIMEOUT",
  });
  await new Promise((resolve) => setTimeout(resolve, 25));
  router.detach();
  await failed;
  expect(messages).toContainEqual({ k: "abort", targetId: "r1" });
});

it("drops a reply received after cancellation and consumes late responses", async () => {
  const controller = new AbortController();
  const { read, deliver } = fixture(() => {});
  const pending = read.queryIndex(byLabel, { signal: controller.signal });
  controller.abort();
  deliver({ k: "res", id: "r1", value: baseline });
  await expect(pending).rejects.toMatchObject({ code: "INDEX_TIMEOUT" });
});

it("retains a typed failure when posting to the worker fails", async () => {
  const { read } = fixture(() => {
    throw new Error("transport failed");
  });
  await expect(read.queryIndex(byLabel)).rejects.toMatchObject({
    code: "INDEX_UNAVAILABLE",
  });
  await expect(read.explainIndex(byLabel, {})).rejects.toMatchObject({
    code: "INDEX_UNAVAILABLE",
  });
  await expect(read.inspectIndexes()).rejects.toMatchObject({
    code: "INDEX_UNAVAILABLE",
  });
});

it("drains other reads and subscriptions even if sending unsubscribe fails", async () => {
  const { read, deliver, router } = fixture((m) => {
    if (m.k === "unsub") throw new Error("disconnected");
  });
  const handlers = { invalidate: vi.fn(), error: vi.fn() };
  const next = read.subscribeIndex(byLabel, {}, handlers);
  deliver({ k: "res", id: "r2", value: baseline });
  const result = await next;
  const pending = read.queryIndex(byLabel);
  router.detach();
  await expect(pending).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  await vi.waitFor(() => expect(handlers.error).toHaveBeenCalledOnce());
  result.unsubscribe();
  expect(handlers.invalidate).not.toHaveBeenCalled();
});

it.each(["cancel", "deliver"])(
  "orders a change during handoff after the baseline: %s",
  async (mode) => {
    const { read, deliver } = fixture(() => {});
    const events: string[] = [];
    const next = read.subscribeIndex(
      byLabel,
      {},
      {
        invalidate: () => {
          events.push("invalidate");
        },
        error: () => {
          events.push("error");
        },
      },
    );
    deliver({ k: "index-event", id: "index-r1" });
    deliver({ k: "res", id: "r2", value: baseline });
    const result = await next;
    events.push("ready");
    if (mode === "cancel") result.unsubscribe();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(events).toEqual(
      mode === "cancel" ? ["ready"] : ["ready", "invalidate"],
    );
  },
);

it("lets unsubscribe suppress a queued disconnect error", async () => {
  const { read, deliver, router } = fixture(() => {});
  const handlers = { invalidate: vi.fn(), error: vi.fn() };
  const next = read.subscribeIndex(byLabel, {}, handlers);
  deliver({ k: "res", id: "r2", value: baseline });
  const result = await next;
  router.detach();
  result.unsubscribe();
  await new Promise((resolve) => setTimeout(resolve, 5));
  expect(handlers.error).not.toHaveBeenCalled();
});
