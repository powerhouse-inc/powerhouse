import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import type { Pool } from "pg";
import { instrumentPgPool } from "../../src/storage/pool-instrumentation.js";

/** A pg.Pool stand-in: only the surface instrumentPgPool touches. */
function fakePool() {
  const pool = Object.assign(new EventEmitter(), {
    totalCount: 0,
    idleCount: 0,
    waitingCount: 0,
    connect: vi.fn(),
  });
  return pool as unknown as Pool & EventEmitter;
}

describe("instrumentPgPool", () => {
  it("handles an idle client error without an unhandled 'error' event", () => {
    const pool = fakePool();
    instrumentPgPool(pool, "test-host");
    expect(pool.listenerCount("error")).toBe(1);
    // An EventEmitter 'error' with no listener throws; with the handler it
    // only logs, as when Postgres drops an idle connection on a switchover.
    expect(() =>
      pool.emit(
        "error",
        Object.assign(
          new Error("terminating connection due to administrator command"),
          {
            code: "57P01",
          },
        ),
      ),
    ).not.toThrow();
  });
});
