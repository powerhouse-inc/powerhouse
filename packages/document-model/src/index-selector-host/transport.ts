import type { SelectorRequest } from "./protocol.js";

export interface SelectorWorker {
  /** A broker can temporarily lose its executor while the tab hosting it changes. */
  reconnecting?(): boolean;
  send(request: SelectorRequest): void;
  close(): Promise<void>;
}

export function createSelectorWorker(
  receive: (reply: unknown) => void,
  lost: () => void,
): SelectorWorker {
  const node = (globalThis as { process?: Partial<NodeJS.Process> }).process
    ?.getBuiltinModule;
  if (node) {
    const Thread = node("node:worker_threads").Worker;
    const source = new URL(import.meta.url).pathname.endsWith(".ts");
    const file = source ? "./source-worker.mts" : "./index-selector-worker.js";
    const worker = new Thread(new URL(file, import.meta.url), {
      name: "index-selector",
      argv: [],
      execArgv: source ? ["--conditions=source"] : [],
      // With an empty environment Windows has no temp directory. Keep
      // tsx's source transforms in memory without inheriting host variables.
      env: source ? { TSX_DISABLE_CACHE: "1" } : {},
      resourceLimits: {
        maxOldGenerationSizeMb: 96,
        maxYoungGenerationSizeMb: 16,
        stackSizeMb: 4,
      },
    });
    worker.on("message", receive);
    worker.on("messageerror", lost);
    worker.on("error", lost);
    worker.on("exit", lost);
    return {
      send: (request) => worker.postMessage(request),
      async close() {
        await worker.terminate();
      },
    };
  }
  const worker = browserWorker(lost);
  worker.onmessage = ({ data }: MessageEvent<unknown>) => receive(data);
  return {
    send: (request) => worker.postMessage(request),
    close() {
      worker.terminate();
      return Promise.resolve();
    },
  };
}

function browserWorker(lost: () => void) {
  const worker = new Worker(
    new URL("./index-selector-worker.js", import.meta.url),
    {
      name: "index-selector",
      type: "module",
    },
  );
  worker.onmessageerror = lost;
  worker.onerror = (event) => {
    event.preventDefault();
    lost();
  };
  return worker;
}

/** A tab starts the worker, then hands its endpoint to the isolated executor. */
export function launchBrowserSelector(port: MessagePort, lost: () => void) {
  const worker = browserWorker(lost);
  try {
    worker.postMessage("connect", [port]);
  } catch (error) {
    worker.terminate();
    throw error;
  }
  return () => worker.terminate();
}
