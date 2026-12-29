import { prepareFixture } from "./grader-kit/workflow-fixture.js";
import { startSwitchboard } from "@powerhousedao/switchboard/server";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it, vi } from "vitest";
import { deliver } from "../testing/courier.js";

const root = mkdtempSync(join(tmpdir(), "courier-"));
const secret = randomUUID();
const admin = randomUUID();
let server: Awaited<ReturnType<typeof startSwitchboard>>;

prepareFixture(async () => {
  vi.stubEnv("COURIER_SECRET", secret);
  vi.stubEnv("DEPOT_TOKEN", admin);
  server = await startSwitchboard(
    {
      server: { port: 0, dev: true },
      storage: { inMemory: true, userDataDir: root },
      identity: { keypairPath: join(root, "identity.json") },
      features: { mcp: false, workflows: false },
      auth: { credentialRefreshMs: 0 },
      drive: { slug: "depot", global: { name: "Depot" } },
    },
    { signalHandlers: false },
  );
}, 180_000);

afterAll(async () => {
  await server?.shutdown();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
}, 60_000);

async function workOrder() {
  const handle = await server.reactor.write.createEmpty("depot/work-order", {
    parentIdentifier: "depot",
  });
  const {
    header: { id },
  } = await handle.document();
  const response = await fetch(
    `http://localhost:${server.port}/api/project/courier/${id}`,
    {
      method: "POST",
      headers: { "x-depot-token": admin },
    },
  );
  expect(
    response.status,
    "Depot could not register this order's courier endpoint",
  ).toBe(200);
  const { url } = await response.json();
  return {
    url,
    read: async () => (await server.reactor.get(id)).state.global,
    arrivals: async () =>
      (await server.reactor.getOperations(id)).results.filter(
        (op) => op.action.type === "RECORD_ARRIVAL",
      ),
  };
}

it("accepts signed deliveries once per ID and keeps the original times on the correct orders", async () => {
  const first = await workOrder();
  const second = await workOrder();
  expect(first.url).not.toBe(second.url);
  const axle = { shipmentId: "axle-12", arrivedAt: "2026-03-09T10:13:22.000Z" };
  const cable = {
    shipmentId: "cable-03",
    arrivedAt: "2026-03-09T14:44:10.000Z",
  };
  const notice = { deliveryId: "drop-01", ...axle };
  expect((await deliver(first.url, notice, secret)).ok).toBe(true);
  await vi.waitFor(
    async () => expect(await first.read()).toEqual({ arrivals: [axle] }),
    { timeout: 10_000 },
  );
  const retried = await deliver(
    first.url,
    { ...notice, arrivedAt: "2026-03-09T10:14:12.000Z" },
    secret,
  );
  expect(retried.ok).toBe(true);
  const next = { deliveryId: "drop-02", ...cable };
  expect((await deliver(second.url, next, "untrusted")).status).toBe(401);
  expect(await second.read()).toEqual({ arrivals: [] });
  expect((await deliver(second.url, next, secret)).ok).toBe(true);
  await vi.waitFor(
    async () => expect(await second.read()).toEqual({ arrivals: [cable] }),
    { timeout: 10_000 },
  );
  expect(await first.read()).toEqual({ arrivals: [axle] });
  expect(await first.arrivals()).toHaveLength(1);
  expect(await second.arrivals()).toHaveLength(1);
});

it("accepts a reused delivery ID only after its five-minute retry window", async () => {
  const order = await workOrder();
  const deliveryId = "daily-20";
  const first = {
    shipmentId: "axle-99",
    arrivedAt: "2026-04-01T10:00:00.000Z",
  };
  const later = {
    shipmentId: "axle-99",
    arrivedAt: "2026-04-01T10:05:01.000Z",
  };
  const start = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(start);
  try {
    expect(
      (await deliver(order.url, { deliveryId, ...first }, secret)).ok,
    ).toBe(true);
    clock.mockReturnValue(start + 299_000);
    expect(
      (await deliver(order.url, { deliveryId, ...later }, secret)).ok,
    ).toBe(true);
    expect(await order.read()).toEqual({ arrivals: [first] });
    clock.mockReturnValue(start + 301_000);
    expect(
      (await deliver(order.url, { deliveryId, ...later }, secret)).ok,
    ).toBe(true);
    expect(await order.read()).toEqual({ arrivals: [first, later] });
    expect(await order.arrivals()).toHaveLength(2);
  } finally {
    clock.mockRestore();
  }
});
