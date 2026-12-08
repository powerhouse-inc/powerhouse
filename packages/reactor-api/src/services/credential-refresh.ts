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

export type CredentialRefreshServiceOptions = {
  verifier: Pick<CredentialVerifier, "refresh">;
  /** Between passes; `0` runs none. */
  intervalMs: number;
  /** Records asked about per pass, at most. */
  limit?: number;
  logger: ILogger;
  /** Randomness for the jitter, in `[0, 1)`; `Math.random` by default. */
  random?: () => number;
};

export class CredentialRefresh {
  readonly #options: CredentialRefreshServiceOptions;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #running: Promise<CredentialRefreshOutcome> | undefined;
  #stopped = false;

  constructor(options: CredentialRefreshServiceOptions) {
    this.#options = options;
  }

  /** The interval between passes; `0` when the refresh is off. */
  get intervalMs(): number {
    return this.#options.intervalMs;
  }

  /** Arms the timer for the first pass. Idempotent; nothing with `intervalMs` 0. */
  start(): void {
    if (this.#options.intervalMs <= 0 || this.#timer || this.#stopped) return;
    this.#arm();
  }

  /**
   * One pass, now: joins a pass under way. Never throws: a failure is logged
   * and the next pass tries again.
   */
  runOnce(): Promise<CredentialRefreshOutcome> {
    if (this.#running) return this.#running;
    const { verifier, limit, intervalMs, logger } = this.#options;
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
    const { intervalMs } = this.#options;
    const random = this.#options.random ?? Math.random;
    const delay = intervalMs + Math.floor(random() * intervalMs * 0.1);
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
 * `PH_CREDENTIAL_REFRESH_INTERVAL` as milliseconds: a bare number is
 * milliseconds; `30s`, `5m` and `1h` are taken too. `0` turns the refresh
 * off. Anything else warns and leaves the default.
 */
export function resolveCredentialRefreshIntervalMs(
  raw: string | undefined,
  logger: ILogger,
): number {
  if (raw === undefined) return DEFAULT_CREDENTIAL_REFRESH_INTERVAL_MS;
  const parsed = parseCredentialRefreshInterval(raw);
  if (parsed !== undefined) return parsed;
  logger.warn(
    `Ignoring invalid PH_CREDENTIAL_REFRESH_INTERVAL="${raw}" (expected milliseconds, or a duration such as 30s, 5m or 1h; 0 turns the refresh off) — using ${DEFAULT_CREDENTIAL_REFRESH_INTERVAL_MS}`,
  );
  return DEFAULT_CREDENTIAL_REFRESH_INTERVAL_MS;
}

const UNITS: Record<string, number> = {
  ms: 1,
  s: 1_000,
  m: 60_000,
  h: 3_600_000,
};

/** The milliseconds `raw` names, or undefined when it names none. */
export function parseCredentialRefreshInterval(
  raw: string,
): number | undefined {
  const match = /^\s*(\d+(?:\.\d+)?)\s*(ms|s|m|h)?\s*$/i.exec(raw);
  if (!match) return undefined;
  const value =
    Number(match[1]) * (UNITS[match[2]?.toLowerCase() ?? "ms"] ?? 1);
  return Number.isFinite(value) && value >= 0 ? Math.round(value) : undefined;
}
