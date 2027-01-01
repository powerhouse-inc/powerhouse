import { once } from "node:events";
import { MessageChannel } from "node:worker_threads";
import { expect, it } from "vitest";
import { runWorker } from "../../../../src/executor/worker/run-worker.js";
import { runProjectionWorker } from "../../../../src/projection/projection-worker/run-projection-worker.js";

it.each([
  { name: "executor", run: runWorker },
  { name: "projection", run: runProjectionWorker },
])(
  "the $name worker detaches its error handlers on disconnect",
  async ({ run }) => {
    const counts = () => [
      process.listenerCount("uncaughtException"),
      process.listenerCount("unhandledRejection"),
    ];
    const before = counts();
    for (let n = 0; n < 12; n++) {
      const { port1, port2 } = new MessageChannel();
      run(port2);
      const closed = once(port2, "close");
      port1.close();
      await closed;
      expect(counts()).toEqual(before);
      expect(port2.listenerCount("message")).toBe(0);
    }
  },
);
