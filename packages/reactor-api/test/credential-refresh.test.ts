// The background refresh of the records: a timer off every request's path
// that asks the verifier for one pass at a time, and the knob that sets it.
import type { CredentialRefreshOutcome } from "@renown/sdk/node";
import type { ILogger } from "document-model";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CredentialRefresh,
  DEFAULT_CREDENTIAL_REFRESH_INTERVAL_MS,
  parseCredentialRefreshInterval,
  resolveCredentialRefreshIntervalMs,
} from "../src/services/credential-refresh.js";

function makeLogger(): ILogger & { lines: string[] } {
  const lines: string[] = [];
  const logger = {
    level: "debug" as const,
    lines,
    verbose: vi.fn(),
    debug: vi.fn(),
    info: (message: string) => lines.push(`info ${message}`),
    warn: (message: string) => lines.push(`warn ${message}`),
    error: vi.fn(),
    errorHandler: vi.fn(),
    child: () => logger,
  };
  return logger as unknown as ILogger & { lines: string[] };
}

const quiet = (): CredentialRefreshOutcome => ({
  asked: 0,
  held: 0,
  withdrawn: [],
  absent: 0,
  unanswered: 0,
});

describe("CredentialRefresh", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("runs a pass an interval after start, then another an interval later, never sooner", async () => {
    vi.useFakeTimers();
    const refresh = vi.fn().mockResolvedValue(quiet());
    const service = new CredentialRefresh({
      verifier: { refresh },
      intervalMs: 60_000,
      limit: 7,
      logger: makeLogger(),
      random: () => 0.5,
    });
    service.start();
    service.start();
    await vi.advanceTimersByTimeAsync(59_999);
    expect(refresh).not.toHaveBeenCalled();
    // The jitter: half of a tenth of the interval on top.
    await vi.advanceTimersByTimeAsync(3_001);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledWith({ limit: 7, intervalMs: 60_000 });
    await vi.advanceTimersByTimeAsync(63_000);
    expect(refresh).toHaveBeenCalledTimes(2);
    service.dispose();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("does nothing with the interval 0", async () => {
    vi.useFakeTimers();
    const refresh = vi.fn().mockResolvedValue(quiet());
    const service = new CredentialRefresh({
      verifier: { refresh },
      intervalMs: 0,
      logger: makeLogger(),
    });
    service.start();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(refresh).not.toHaveBeenCalled();
    expect(service.intervalMs).toBe(0);
  });

  it("never doubles a pass under way, and waits a whole interval after it ends", async () => {
    vi.useFakeTimers();
    let finish: ((outcome: CredentialRefreshOutcome) => void) | undefined;
    const refresh = vi.fn(
      () =>
        new Promise<CredentialRefreshOutcome>((resolve) => {
          finish = resolve;
        }),
    );
    const service = new CredentialRefresh({
      verifier: { refresh },
      intervalMs: 1_000,
      logger: makeLogger(),
      random: () => 0,
    });
    service.start();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(refresh).toHaveBeenCalledTimes(1);
    // A pass that takes three intervals: no timer fires meanwhile.
    await vi.advanceTimersByTimeAsync(3_000);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(service.runOnce()).toBe(service.runOnce());
    finish!(quiet());
    // The pass ends, the timer is armed again: a whole interval from now.
    await vi.advanceTimersByTimeAsync(999);
    expect(refresh).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(refresh).toHaveBeenCalledTimes(2);
    service.dispose();
  });

  it("logs each credential Renown withdrew, and a pass that failed, without stopping", async () => {
    const logger = makeLogger();
    const refresh = vi
      .fn<() => Promise<CredentialRefreshOutcome>>()
      .mockResolvedValueOnce({
        ...quiet(),
        asked: 2,
        withdrawn: [
          {
            id: "0123456789abcdef0123456789abcdef",
            address: "0xabc",
            label: "agent X",
            renownUrl: "https://renown.example",
          },
        ],
        unanswered: 1,
      })
      .mockRejectedValueOnce(new Error("disk full"))
      .mockResolvedValueOnce(quiet());
    const service = new CredentialRefresh({
      verifier: { refresh },
      intervalMs: 60_000,
      logger,
    });
    expect((await service.runOnce()).withdrawn).toHaveLength(1);
    expect(logger.lines).toEqual([
      "info Credential @id of @address (@label) was withdrawn at @renown: its record is withdrawn here",
    ]);
    expect(await service.runOnce()).toEqual(quiet());
    expect(logger.lines.at(-1)).toBe("warn Credential refresh: @error");
    expect(await service.runOnce()).toEqual(quiet());
    expect(refresh).toHaveBeenCalledTimes(3);
  });
});

describe("PH_CREDENTIAL_REFRESH_INTERVAL", () => {
  it("reads milliseconds, durations and 0", () => {
    expect(parseCredentialRefreshInterval("30000")).toBe(30_000);
    expect(parseCredentialRefreshInterval(" 45s ")).toBe(45_000);
    expect(parseCredentialRefreshInterval("5m")).toBe(300_000);
    expect(parseCredentialRefreshInterval("1h")).toBe(3_600_000);
    expect(parseCredentialRefreshInterval("1.5m")).toBe(90_000);
    expect(parseCredentialRefreshInterval("250ms")).toBe(250);
    expect(parseCredentialRefreshInterval("0")).toBe(0);
    for (const bad of ["", " ", "soon", "-1", "2d", "1m30s"]) {
      expect(parseCredentialRefreshInterval(bad)).toBeUndefined();
    }
  });

  it("falls back to a minute, with a warning, on what it cannot read", () => {
    const logger = makeLogger();
    expect(resolveCredentialRefreshIntervalMs(undefined, logger)).toBe(
      DEFAULT_CREDENTIAL_REFRESH_INTERVAL_MS,
    );
    expect(resolveCredentialRefreshIntervalMs("2m", logger)).toBe(120_000);
    expect(logger.lines).toEqual([]);
    expect(resolveCredentialRefreshIntervalMs("soon", logger)).toBe(
      DEFAULT_CREDENTIAL_REFRESH_INTERVAL_MS,
    );
    expect(logger.lines[0]).toContain('PH_CREDENTIAL_REFRESH_INTERVAL="soon"');
  });
});
