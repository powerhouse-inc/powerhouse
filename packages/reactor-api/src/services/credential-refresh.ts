import type {
  CredentialRefreshOutcome,
  CredentialVerifier,
} from "@renown/sdk/node";
import type { ILogger } from "document-model";

/**
 * The background refresh of the host's credential records (F3b): the host
 * accepts on the evidence it holds and never waits for evidence at the door,
 * so what reaches the records from Renown is this, not the door. Each pass
 * asks the verifier to re-check the recorded credentials asked about longest
 * ago at the Renown that holds them (`CredentialVerifier.refresh`); a
 * credential Renown's read model lists as revoked gets the tombstone a
 * withdrawal writes, and the door refuses it from the next request. No request is ever
 * delayed or refused because a pass has not run or Renown is unreachable:
 * the pass runs on its own timer, off every request's path.
 *
 * The timer waits the interval plus a little, never less (jitter up to a
 * tenth), so a record asked at one pass is due again at the next; a pass
 * still running when the timer fires is left to finish, and the next one
 * waits a whole interval again. Replicas each run their own.
 */

/** How often the records are re-checked, and the most asked about per pass. */
export const DEFAULT_CREDENTIAL_REFRESH_INTERVAL_MS = 60_000;
export const DEFAULT_CREDENTIAL_REFRESH_LIMIT = 100;
/**
 * The least and the most the interval can be: below, a host polls Renown (one
 * service for every host) without end; above, nothing is gained, and a
 * timer cannot wait it anyway. A value outside is clamped, with a warning.
 */
export const MIN_CREDENTIAL_REFRESH_INTERVAL_MS = 10_000;
export const MAX_CREDENTIAL_REFRESH_INTERVAL_MS = 24 * 3_600_000;
/** The most `setTimeout` waits: a longer delay fires after one millisecond. */
const MAX_TIMER_DELAY_MS = 2 ** 31 - 1;

export type CredentialRefreshServiceOptions = {
  verifier: Pick<CredentialVerifier, "refresh">;
  /** Between passes; `0` runs none. Else clamped to the bounds, with a warning. */
  intervalMs: number;
  /** Records asked about per pass, at most. */
  limit?: number;
  logger: ILogger;
  /** Randomness for the jitter, in `[0, 1)`; `Math.random` by default. */
  random?: () => number;
};

export class CredentialRefresh {
  readonly #options: CredentialRefreshServiceOptions;
  readonly #intervalMs: number;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #running: Promise<CredentialRefreshOutcome> | undefined;
  #stopped = false;

  constructor(options: CredentialRefreshServiceOptions) {
    this.#options = options;
    this.#intervalMs = clampCredentialRefreshIntervalMs(
      options.intervalMs,
      options.logger,
    );
  }

  /** The interval between passes, within the bounds; `0` when the refresh is off. */
  get intervalMs(): number {
    return this.#intervalMs;
  }

  /** Arms the timer for the first pass. Idempotent; nothing with `intervalMs` 0. */
  start(): void {
    if (this.#intervalMs <= 0 || this.#timer || this.#stopped) return;
    this.#arm();
  }

  /**
   * One pass, now: joins a pass under way. Never throws: a failure is logged
   * and the next pass tries again.
   */
  runOnce(): Promise<CredentialRefreshOutcome> {
    if (this.#running) return this.#running;
    const { verifier, limit, logger } = this.#options;
    const intervalMs = this.#intervalMs;
    this.#running = verifier
      .refresh({
        ...(limit !== undefined ? { limit } : {}),
        ...(intervalMs > 0 ? { intervalMs } : {}),
      })
      .then(
        (outcome) => {
          for (const w of outcome.withdrawn) {
            logger.info(
              "Credential @id of @address (@label) was withdrawn at @renown: its record is withdrawn here",
              w.id.slice(0, 8),
              w.address,
              w.label,
              w.renownUrl,
            );
          }
          if (outcome.unanswered > 0) {
            logger.debug(
              "Credential refresh: @count of @asked records had no answer from Renown; asked again next time",
              outcome.unanswered,
              outcome.asked,
            );
          }
          return outcome;
        },
        (error: unknown) => {
          logger.warn("Credential refresh: @error", String(error));
          return {
            asked: 0,
            held: 0,
            withdrawn: [],
            absent: 0,
            unanswered: 0,
          } satisfies CredentialRefreshOutcome;
        },
      )
      .finally(() => {
        this.#running = undefined;
      });
    return this.#running;
  }

  dispose(): void {
    this.#stopped = true;
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = undefined;
  }

  #arm(): void {
    const delay = credentialRefreshDelayMs(
      this.#intervalMs,
      this.#options.random ?? Math.random,
    );
    this.#timer = setTimeout(() => {
      this.#timer = undefined;
      if (this.#stopped) return;
      void this.runOnce().finally(() => {
        if (!this.#stopped && !this.#timer) this.#arm();
      });
    }, delay);
    this.#timer.unref?.();
  }
}

/**
 * The timer's wait before a pass: the interval plus a jitter of up to a
 * tenth, and never more than a timer can take (a longer delay fires at once).
 */
export function credentialRefreshDelayMs(
  intervalMs: number,
  random: () => number = Math.random,
): number {
  return Math.min(
    intervalMs + Math.floor(random() * intervalMs * 0.1),
    MAX_TIMER_DELAY_MS,
  );
}

/**
 * `ms` within the interval's bounds: `0` (or less) is off and stays so; any
 * other value is at least 10 s and at most 24 h, one warning naming the value
 * and the bound applied when it was outside. `named` says the value as it was
 * given, `hint` adds to the warning on a value below the least.
 */
export function clampCredentialRefreshIntervalMs(
  ms: number,
  logger: ILogger,
  o: { named?: string; hint?: string } = {},
): number {
  if (ms <= 0) return 0;
  const named = o.named ?? `${ms} ms`;
  if (ms < MIN_CREDENTIAL_REFRESH_INTERVAL_MS) {
    logger.warn(
      `The credential refresh interval ${named} is below the least, 10 s: the records are re-checked every 10 s.${o.hint ? ` ${o.hint}` : ""}`,
    );
    return MIN_CREDENTIAL_REFRESH_INTERVAL_MS;
  }
  if (ms > MAX_CREDENTIAL_REFRESH_INTERVAL_MS) {
    logger.warn(
      `The credential refresh interval ${named} is above the most, 24 h: the records are re-checked every 24 h.`,
    );
    return MAX_CREDENTIAL_REFRESH_INTERVAL_MS;
  }
  return ms;
}

/**
 * `PH_CREDENTIAL_REFRESH_INTERVAL` as milliseconds: a bare number is
 * milliseconds; `30s`, `5m` and `1h` are taken too. `0` turns the refresh
 * off; any other value is clamped to [10 s, 24 h] with a warning. Anything
 * unreadable warns and leaves the default.
 */
export function resolveCredentialRefreshIntervalMs(
  raw: string | undefined,
  logger: ILogger,
): number {
  if (raw === undefined) return DEFAULT_CREDENTIAL_REFRESH_INTERVAL_MS;
  const parsed = parseCredentialRefreshInterval(raw);
  if (parsed === undefined) {
    logger.warn(
      `Ignoring invalid PH_CREDENTIAL_REFRESH_INTERVAL="${raw}" (expected milliseconds, or a duration such as 30s, 5m or 1h; 0 turns the refresh off) — using ${DEFAULT_CREDENTIAL_REFRESH_INTERVAL_MS}`,
    );
    return DEFAULT_CREDENTIAL_REFRESH_INTERVAL_MS;
  }
  const bare = !/[a-z]/i.test(raw);
  return clampCredentialRefreshIntervalMs(parsed, logger, {
    named: `PH_CREDENTIAL_REFRESH_INTERVAL="${raw.trim()}" (${parsed} ms)`,
    ...(bare && parsed < MIN_CREDENTIAL_REFRESH_INTERVAL_MS
      ? { hint: "A bare number is milliseconds; write `60s` for seconds." }
      : {}),
  });
}

const UNITS: Record<string, number> = {
  ms: 1,
  s: 1_000,
  m: 60_000,
  h: 3_600_000,
};

/**
 * The milliseconds `raw` names, or undefined when it names none. Only `0`
 * itself is 0: a value above 0 that rounds to none is one millisecond, so a
 * `0.4` is clamped to the least, not read as off.
 */
export function parseCredentialRefreshInterval(
  raw: string,
): number | undefined {
  const match = /^\s*(\d+(?:\.\d+)?)\s*(ms|s|m|h)?\s*$/i.exec(raw);
  if (!match) return undefined;
  const value =
    Number(match[1]) * (UNITS[match[2]?.toLowerCase() ?? "ms"] ?? 1);
  if (!Number.isFinite(value) || value < 0) return undefined;
  return value > 0 ? Math.max(1, Math.round(value)) : 0;
}
