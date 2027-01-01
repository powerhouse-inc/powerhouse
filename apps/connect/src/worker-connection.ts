import {
  RPC_DEFAULT_TIMEOUT_MS,
  type IRpcTransport,
  type MessageRouter,
} from "@powerhousedao/reactor-browser/rpc";
import {
  getWorkerConnectionStatus,
  setWorkerConnectionStatus,
} from "./connection-state.js";

const PING_INTERVAL_MS = 2000;

/** A browser can preserve the port across owner loss, even after the heartbeat stops. */
export function watchWorkerOwner(
  transport: IRpcTransport,
  replaced: () => void,
) {
  let owner: string | undefined;
  const stop = transport.onMessage((message) => {
    if (message.k !== "worker-open" && message.k !== "pong") return;
    owner ??= message.ownerId;
    if (message.ownerId === owner) return;
    stop();
    replaced();
  });
  return stop;
}

export function watchWorkerConnection(
  router: MessageRouter,
  transport: IRpcTransport,
) {
  let counter = 0;
  let paused = false;
  let disposed = false;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  const pings = new Map<string, number>();

  function reset() {
    clearTimeout(deadline);
    deadline = undefined;
    pings.clear();
  }

  function lost(reason: "silent" | "closed") {
    router.setReachable(false, reason);
    if (getWorkerConnectionStatus() !== "failed")
      setWorkerConnectionStatus("lost");
  }

  const stop = transport.onMessage((message) => {
    if (paused) return;
    if (message.k === "pong" && pings.has(message.id)) {
      reset();
      router.setReachable(true);
      setWorkerConnectionStatus("connected");
    } else if (
      router.connected &&
      (message.k === "res" || message.k === "err")
    ) {
      reset();
    }
  });

  function ping() {
    if (paused) return;
    const id = `ping${++counter}`;
    const now = performance.now();
    for (const [key, sent] of pings) {
      if (now - sent < RPC_DEFAULT_TIMEOUT_MS) break;
      pings.delete(key);
    }
    pings.set(id, now);
    // Synchronous PGlite calls also block pongs. Measure silence across the
    // whole RPC window instead of counting overlapping missed pings.
    if (!deadline && router.connected)
      deadline = setTimeout(() => lost("silent"), RPC_DEFAULT_TIMEOUT_MS);
    router.post({ k: "ping", id, databaseClock: true });
  }

  const interval = setInterval(ping, PING_INTERVAL_MS);
  function dispose() {
    if (disposed) return;
    disposed = true;
    paused = true;
    clearInterval(interval);
    reset();
    stop();
  }
  return {
    pause() {
      if (disposed || paused) return;
      paused = true;
      reset();
      router.post({ k: "suspend" });
    },
    resume() {
      if (disposed || !paused) return;
      router.post({ k: "resume" });
      paused = false;
      ping();
    },
    disconnected: () => {
      if (disposed) return;
      dispose();
      lost("closed");
    },
    dispose,
  };
}
