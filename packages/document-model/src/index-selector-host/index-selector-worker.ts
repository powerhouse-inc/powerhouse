import {
  createIndexSelectorExecutor,
  ModelIndexError,
} from "@powerhousedao/shared/definition/selector-runtime";
import type { SelectorReply, SelectorRequest } from "./protocol.js";

async function evaluate(request: SelectorRequest): Promise<SelectorReply> {
  try {
    const { handle, selector, program, encoded, limits } = request;
    const execute = createIndexSelectorExecutor([program], limits);
    const value = await execute({
      handle,
      selector,
      input: JSON.parse(encoded),
    });
    return { ok: true, value };
  } catch (error) {
    const issue = error instanceof ModelIndexError ? error.issue : undefined;
    if (
      issue === "INPUT" ||
      issue === "REVISION" ||
      issue === "CAPABILITY" ||
      issue === "LIMIT"
    ) {
      return { ok: false, issue };
    }
    return { ok: false, issue: "SELECTOR" };
  }
}

const node = (globalThis as { process?: Partial<NodeJS.Process> }).process
  ?.getBuiltinModule;
const parent = node?.("node:worker_threads").parentPort;
if (parent) {
  parent.on("message", (request: SelectorRequest) => {
    void evaluate(request).then((reply) => parent.postMessage(reply));
  });
  parent.postMessage({ ready: true });
} else {
  globalThis.onmessage = ({
    data,
    ports,
  }: MessageEvent<SelectorRequest | "connect">) => {
    if (data === "connect") {
      const client = ports[0];
      globalThis.onmessage = null;
      client.onmessage = ({ data }: MessageEvent<SelectorRequest>) => {
        void evaluate(data).then((reply) => client.postMessage(reply));
      };
      client.postMessage({ ready: true });
      return;
    }
    void evaluate(data).then((reply) => globalThis.postMessage(reply));
  };
  globalThis.postMessage({ ready: true });
}
