import { selectorControl } from "./selector-control.js";
import { launchBrowserSelector } from "document-model/index-selector-host";

/** The tab creates workers. Only the two workers hold the data channel. */
export function offerSelectorWorkers() {
  if (typeof Worker !== "function") return;
  const { port1, port2 } = new MessageChannel();
  const active = new Map<number, () => void>();
  let closed = false;
  const stop = (id: number) => {
    const terminate = active.get(id);
    active.delete(id);
    terminate?.();
  };
  const close = () => {
    if (closed) return;
    closed = true;
    port1.close();
    for (const id of active.keys()) stop(id);
  };
  port1.onmessage = (event: MessageEvent<unknown>) => {
    const control = selectorControl(event);
    if (!control) return;
    const { id, kind } = control;
    if (kind === "release") return stop(id);
    if (kind !== "open") return;
    const port = event.ports[0];
    if (closed || active.has(id)) {
      port.close();
      return;
    }
    const lost = () => {
      if (!active.has(id)) return;
      stop(id);
      port1.postMessage({ kind: "lost", id });
    };
    try {
      active.set(id, launchBrowserSelector(port, lost));
    } catch {
      port.close();
      port1.postMessage({ kind: "lost", id });
    }
  };
  port1.addEventListener("close", close, { once: true });
  port1.onmessageerror = close;
  return { port: port2, close };
}
