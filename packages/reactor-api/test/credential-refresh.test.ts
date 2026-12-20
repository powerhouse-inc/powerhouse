// The background refresh of the records: a timer off every request's path
// that asks the verifier for one pass at a time, and the knob that sets it.
import type { CredentialRefreshOutcome } from "@renown/sdk/node";
import type { ILogger } from "document-model";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CredentialRefresh,
  DEFAULT_CREDENTIAL_REFRESH_INTERVAL_MS,
  MAX_CREDENTIAL_REFRESH_INTERVAL_MS,
  MIN_CREDENTIAL_REFRESH_INTERVAL_MS,
  credentialRefreshDelayMs,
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
      intervalMs: 10_000,
      logger: makeLogger(),
      random: () => 0,
    });
    service.start();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(refresh).toHaveBeenCalledTimes(1);
    // A pass that takes three intervals: no timer fires meanwhile.
    await vi.advanceTimersByTimeAsync(30_000);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(service.runOnce()).toBe(service.runOnce());
    finish!(quiet());
    // The pass ends, the timer is armed again: a whole interval from now.
    await vi.advanceTimersByTimeAsync(9_999);
    expect(refresh).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(refresh).toHaveBeenCalledTimes(2);
    service.dispose();
  });

  it("keeps its interval within the bounds, warning once, and 0 off", async () => {
    vi.useFakeTimers();
    const logger = makeLogger();
    const refresh = vi.fn().mockResolvedValue(quiet());
    const short = new CredentialRefresh({
      verifier: { refresh },
      intervalMs: 5,
      logger,
      random: () => 0,
    });
    expect(short.intervalMs).toBe(MIN_CREDENTIAL_REFRESH_INTERVAL_MS);
    expect(logger.lines).toEqual([
      "warn The credential refresh interval 5 ms is below the least, 10 s: the records are re-checked every 10 s.",
    ]);
    short.start();
    await vi.advanceTimersByTimeAsync(9_999);
    expect(refresh).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(refresh).toHaveBeenCalledWith({ intervalMs: 10_000 });
    short.dispose();
    const long = new CredentialRefresh({
      verifier: { refresh },
      intervalMs: 48 * 3_600_000,
      logger,
    });
    expect(long.intervalMs).toBe(MAX_CREDENTIAL_REFRESH_INTERVAL_MS);
    expect(logger.lines).toHaveLength(2);
    expect(logger.lines[1]).toContain("172800000 ms is above the most, 24 h");
    const off = new CredentialRefresh({
      verifier: { refresh },
      intervalMs: 0,
      logger,
    });
    expect(off.intervalMs).toBe(0);
    const within = new CredentialRefresh({
      verifier: { refresh },
      intervalMs: 60_000,
      logger,
    });
    expect(within.intervalMs).toBe(60_000);
    expect(logger.lines).toHaveLength(2);
  });

  it("never asks a timer for more than it can wait", () => {
    expect(credentialRefreshDelayMs(60_000, () => 0.5)).toBe(63_000);
    expect(credentialRefreshDelayMs(600 * 3_600_000, () => 0.99)).toBe(
      2 ** 31 - 1,
    );
    expect(credentialRefreshDelayMs(2 ** 31 - 1, () => 0)).toBe(2 ** 31 - 1);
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
    expect(parseCredentialRefreshInterval("0.0")).toBe(0);
    // Not 0: above it, however little, is a value to clamp, not off.
    expect(parseCredentialRefreshInterval("0.4")).toBe(1);
    for (const bad of ["", " ", "soon", "-1", "2d", "1m30s"]) {
      expect(parseCredentialRefreshInterval(bad)).toBeUndefined();
    }
  });

  it("clamps the knob to [10 s, 24 h] with one warning naming the value and the bound", () => {
    const logger = makeLogger();
    // The bounds themselves, and 0, pass without a word.
    expect(resolveCredentialRefreshIntervalMs("10s", logger)).toBe(10_000);
    expect(resolveCredentialRefreshIntervalMs("24h", logger)).toBe(
      24 * 3_600_000,
    );
    expect(resolveCredentialRefreshIntervalMs("0", logger)).toBe(0);
    expect(logger.lines).toEqual([]);
    // A bare number below 10 s: milliseconds, as documented, with the hint.
    expect(resolveCredentialRefreshIntervalMs("60", logger)).toBe(10_000);
    expect(logger.lines).toEqual([
      'warn The credential refresh interval PH_CREDENTIAL_REFRESH_INTERVAL="60" (60 ms) is below the least, 10 s: the records are re-checked every 10 s. A bare number is milliseconds; write `60s` for seconds.',
    ]);
    // 0.4 is not 0: clamped to 10 s, with the warning.
    expect(resolveCredentialRefreshIntervalMs("0.4", logger)).toBe(10_000);
    expect(logger.lines).toHaveLength(2);
    expect(logger.lines[1]).toContain('PH_CREDENTIAL_REFRESH_INTERVAL="0.4"');
    expect(logger.lines[1]).toContain("write `60s`");
    // A duration below 10 s: no hint about bare numbers.
    expect(resolveCredentialRefreshIntervalMs("5s", logger)).toBe(10_000);
    expect(logger.lines).toHaveLength(3);
    expect(logger.lines[2]).toContain(
      '"5s" (5000 ms) is below the least, 10 s',
    );
    expect(logger.lines[2]).not.toContain("bare");
    // Above 24 h: clamped to the most.
    expect(resolveCredentialRefreshIntervalMs("48h", logger)).toBe(
      24 * 3_600_000,
    );
    expect(logger.lines).toHaveLength(4);
    expect(logger.lines[3]).toBe(
      'warn The credential refresh interval PH_CREDENTIAL_REFRESH_INTERVAL="48h" (172800000 ms) is above the most, 24 h: the records are re-checked every 24 h.',
    );
    // ~600 h, which would overflow a timer: the clamp lands well below.
    expect(resolveCredentialRefreshIntervalMs("600h", logger)).toBe(
      24 * 3_600_000,
    );
    expect(logger.lines).toHaveLength(5);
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
