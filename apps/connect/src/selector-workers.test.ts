import { sealIndexSelectorProgram } from "@powerhousedao/shared/definition";
import { IndexSelectorHost } from "document-model/index-selector-host";
import { afterEach, describe, expect, it, vi } from "vitest";
import { offerSelectorWorkers } from "./selector-worker-client.js";
import { SelectorWorkers } from "./selector-workers.js";

const program = sealIndexSelectorProgram({
  id: ["test/worker", 1, "byRisk", "select"],
  revision: 1,
  toolchain: "test",
  body: ["literal", "LOW"],
});
const names = ["2", "10", "title", "\uE000", "\u{10000}"];

function brokers() {
  const workers: TabWorker[] = [];
  class TabWorker {
    port?: MessagePort;
    onmessageerror?: () => void;
    requests = 0;
    terminated = false;
    postMessage(message: string, [port]: [MessagePort]) {
      expect(message).toBe("connect");
      this.port = port;
      port.onmessage = () => {
        this.requests++;
        processRequest(this);
      };
      workers.push(this);
      port.postMessage({ ready: true });
    }
    reply() {
      this.port?.postMessage({ ok: true, value: names });
    }
    terminate() {
      this.terminated = true;
      this.port?.close();
    }
  }
  vi.stubGlobal("Worker", TabWorker);
  const broker = new SelectorWorkers();
  const host = new IndexSelectorHost({}, broker.spawn);
  const tabs = Array.from({ length: 2 }, () => {
    const offer = offerSelectorWorkers()!;
    const tab = broker.attach(offer.port);
    return {
      ...tab,
      dispose: () => {
        tab.close();
        offer.close();
      },
    };
  });
  let processRequest = (worker: TabWorker) => worker.reply();
  return {
    host,
    workers,
    tabs,
    onRequest(fn: typeof processRequest) {
      processRequest = fn;
    },
    async close() {
      await host.shutdown();
      for (const tab of tabs) tab.dispose();
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("selector tab handover", () => {
  it("replays the outstanding request once and ignores a late loss from the paused tab", async () => {
    const cluster = brokers();
    const { tabs, workers, host } = cluster;
    try {
      cluster.onRequest((worker) => {
        if (worker === workers[0]) tabs[0].pause();
        else {
          workers[0].onmessageerror?.();
          worker.reply();
        }
      });
      await host.start([program]);
      expect(host.available).toBe(true);
      expect(workers.map((worker) => worker.requests)).toEqual([1, 2]);
      await vi.waitFor(() => expect(workers[0].terminated).toBe(true));
      tabs[0].resume();
      tabs[1].close();
      await vi.waitFor(() => expect(workers).toHaveLength(3));
      expect(workers[2].requests).toBe(0);
    } finally {
      await cluster.close();
    }
    expect(workers.every((worker) => worker.terminated)).toBe(true);
  });

  it("does not cycle between launchers that become ready but fail every request", async () => {
    const cluster = brokers();
    const { workers, host } = cluster;
    try {
      cluster.onRequest((worker) => {
        if (workers.length > 2) worker.reply();
        else worker.onmessageerror?.();
      });
      await host.start([program]);
      expect(workers.map((worker) => worker.requests)).toEqual([1, 1]);
      expect(host.available).toBe(false);
      expect(host.needsProbe).toBe(true);
      cluster.onRequest((worker) => worker.reply());
      await host.ensureAvailable();
      expect(host.available).toBe(true);
      expect(workers.map((worker) => worker.requests)).toEqual([1, 1, 2]);
    } finally {
      await cluster.close();
    }
  });

  it("discards unmatched launch ports and retires each executor exactly once", async () => {
    const cluster = brokers();
    const offer = offerSelectorWorkers()!;
    const { port1, port2 } = new MessageChannel();
    const closed = vi.fn();
    port1.addEventListener("close", closed);
    port1.start();
    try {
      offer.port.postMessage({ kind: "release", id: 1 }, [port2]);
      await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());
      expect(cluster.workers).toHaveLength(0);
    } finally {
      offer.close();
      port1.close();
      offer.port.close();
      await cluster.close();
    }
  });
});
