import { selectorControl } from "./selector-control.js";
import type { IndexSelectorWorkerFactory } from "document-model/index-selector-host";

type Request = Parameters<ReturnType<IndexSelectorWorkerFactory>["send"]>[0];

interface Lease {
  owner: MessagePort;
  data: MessagePort;
  replace: () => void;
  ready: boolean;
}

function ready(value: unknown) {
  return (
    value !== null &&
    typeof value === "object" &&
    "ready" in value &&
    Object.keys(value).length === 1 &&
    value.ready === true
  );
}

/** A SharedWorker may have no Worker constructor. Use a connected tab only to launch the executor. */
export class SelectorWorkers {
  private readonly tabs = new Set<MessagePort>();
  private readonly leases = new Map<number, Lease>();
  private next = 0;

  attach(owner: MessagePort) {
    let closed = false;
    this.tabs.add(owner);
    const pause = () => {
      this.tabs.delete(owner);
      for (const lease of this.leases.values())
        if (lease.owner === owner) lease.replace();
    };
    const close = () => {
      if (closed) return;
      closed = true;
      pause();
      owner.close();
    };
    owner.addEventListener("close", close, { once: true });
    owner.onmessageerror = close;
    owner.onmessage = (event: MessageEvent<unknown>) => {
      const control = selectorControl(event);
      if (!control) return;
      if (control.kind !== "lost") {
        event.ports[0]?.close();
        return;
      }
      const lease = this.leases.get(control.id);
      if (lease?.owner === owner) lease.replace();
    };
    return {
      pause,
      resume: () => {
        if (!closed) this.tabs.add(owner);
      },
      close,
    };
  }

  readonly spawn: IndexSelectorWorkerFactory = (receive, lost) => {
    let current: Lease | undefined;
    let connected = false;
    let pending: Request | undefined;
    let closed = false;
    let replayed = false;
    let id: number;
    const tried = new Set<MessagePort>();
    const release = () => {
      if (!current) return;
      this.leases.delete(id);
      const { data, owner } = current;
      current = undefined;
      data.close();
      owner.postMessage({ kind: "release", id });
    };
    const replace = () => {
      release();
      if (closed) return;
      if (pending) replayed = true;
      const owner = Array.from(this.tabs).find((port) => !tried.has(port));
      if (!owner) {
        queueMicrotask(() => {
          if (!closed) lost();
        });
        return;
      }
      tried.add(owner);
      const { port1: data, port2 } = new MessageChannel();
      const lease: Lease = { owner, data, replace, ready: false };
      current = lease;
      id = ++this.next;
      this.leases.set(id, lease);
      const failed = () => {
        if (current === lease) replace();
      };
      data.addEventListener("close", failed, { once: true });
      data.onmessageerror = failed;
      data.onmessage = ({ data: reply, ports }: MessageEvent<unknown>) => {
        for (const port of ports) port.close();
        if (current !== lease) return;
        if (ports.length) return failed();
        if (!lease.ready) {
          if (!ready(reply)) return failed();
          lease.ready = true;
          if (!connected) {
            connected = true;
            receive(reply);
          } else if (pending) data.postMessage(pending);
          return;
        }
        if (!pending || ready(reply)) return failed();
        // A ready signal alone does not prove this tab can execute a request.
        tried.clear();
        tried.add(owner);
        replayed = false;
        pending = undefined;
        receive(reply);
      };
      try {
        owner.postMessage({ kind: "open", id }, [port2]);
      } catch {
        port2.close();
        failed();
      }
    };
    replace();
    return {
      reconnecting: () => !current?.ready || replayed,
      send(request) {
        replayed = !current?.ready;
        pending = request;
        if (current?.ready) current.data.postMessage(request);
      },
      close() {
        closed = true;
        pending = undefined;
        release();
        return Promise.resolve();
      },
    };
  };
}
