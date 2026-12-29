import { prepareFixture } from "./grader-kit/workflow-fixture.js";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, describe, expect, it } from "vitest";
import { buildPackage, testMutations } from "./grader-kit/workflow-piece.js";

describe("the installed scheduling piece", () => {
  let pkg: ReturnType<typeof buildPackage>;
  prepareFixture(() => {
    pkg = buildPackage();
  }, 240_000);
  afterAll(() => pkg?.close());

  it("offers New booking as a polling trigger", async () => {
    const { piece } = await pkg.load("@dispatch/piece-scheduling");
    expect(piece.getTrigger?.("new-booking")).toMatchObject({
      displayName: "New booking",
      type: "POLLING",
      props: { feedUrl: { type: "SHORT_TEXT", required: true } },
    });
  });

  it("emits only new bookings across a worker restart and isolates workflow cursors", async () => {
    const { dir } = await pkg.load("@dispatch/piece-scheduling");
    const entries = ["Z-17", "T-6", "A-100", "M-77", "C-3"].map((id, i) => ({
      id,
      sequence: 8 + i * 3,
      address: `${i + 10} Pine Street`,
    }));
    const [a, b, c, d, e] = entries;
    const pages = [[a, b], [b, c], [b, c, d], [b, c, d], [], [c, d, e], [a, b]];
    const vendor = createServer((_req, res) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(pages.shift()));
    });
    const root = mkdtempSync(join(tmpdir(), "booking-poll-"));
    vendor.listen(0, "127.0.0.1");
    await once(vendor, "listening");
    const feed = `http://127.0.0.1:${(vendor.address() as AddressInfo).port}/bookings`;
    async function runWorker(workflow: string, count: number) {
      const output = join(root, "deliveries.json");
      await promisify(execFile)(
        process.execPath,
        [
          "eval-grader/worker.ts",
          dir,
          feed,
          join(root, workflow),
          output,
          String(count),
        ],
        { timeout: 30_000 },
      );
      return JSON.parse(readFileSync(output, "utf8"));
    }
    try {
      expect(await runWorker("north", 2)).toEqual([[a, b], [c]]);
      expect(await runWorker("north", 4)).toEqual([[d], [], [], [e]]);
      expect(await runWorker("south", 1)).toEqual([[a, b]]);
      expect(pages).toHaveLength(0);
    } finally {
      vendor.close();
      rmSync(root, { recursive: true, force: true });
    }
  }, 100_000);
});

it("includes a test that fails when the trigger forgets its cursor", () => {
  testMutations("pieces/scheduling", ["lost-cursor"]);
}, 190_000);
