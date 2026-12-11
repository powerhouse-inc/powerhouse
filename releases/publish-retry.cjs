"use strict";
// Retries one package's `pnpm publish` when it fails for a reason that a second
// attempt can cure: Sigstore refusing to sign the provenance (its Rekor log
// answered 500 four times on 2026-12-11, failing a 43-package release each
// time), a registry 5xx or 429, or a dropped connection. A refusal (403, 404,
// a bad manifest, an expired credential) is thrown back at once.
//
// patch-nx-publish.ts wraps the executor's execSync call with publishWithRetry
// at release time; nx stays untouched on disk otherwise. Plain CommonJS with
// no dependencies, so the patched executor can require it from anywhere.

const DEFAULT_ATTEMPTS = 6;
const DEFAULT_BASE_MS = 5_000;
const DEFAULT_MAX_DELAY_MS = 60_000;

// Signing happens before the upload, so a signing failure never published.
const SIGNING = [/ERR_PNPM_PROVENANCE_SIGN/, /failed to sign the provenance/i];

// The registry, or the way to it, failed; the upload may or may not have landed.
const TRANSIENT = [
  /\bE(5\d\d|429|408)\b/,
  /\b5\d\d (Internal Server Error|Bad Gateway|Service Unavailable|Gateway Time-?out)\b/i,
  /\bERR_PNPM_FETCH_(5\d\d|429|408|TIMEOUT)\b/,
  /\bERR_PNPM_META_FETCH_FAIL\b/,
  /\b(ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|ENOTFOUND|EPIPE|ERR_SOCKET_TIMEOUT|UND_ERR_\w+)\b/,
  /socket hang up|fetch failed|network timeout|Too Many Requests/i,
];

// The registry already has this version: an earlier attempt's upload landed
// although pnpm reported it as failed.
const ALREADY_PUBLISHED = [
  /EPUBLISHCONFLICT/,
  /cannot publish over/i,
  /previously published/i,
  /\bE409\b/,
];

function text(err) {
  if (!err) return "";
  const parts = [err.message, err.stdout, err.stderr].map((p) =>
    p == null ? "" : String(p),
  );
  return parts.join("\n");
}

function matches(patterns, s) {
  return patterns.some((p) => p.test(s));
}

/** "signing" | "transient" | null: whether and why a retry can help. */
function classify(err) {
  const s = text(err);
  if (matches(SIGNING, s)) return "signing";
  if (matches(TRANSIENT, s)) return "transient";
  return null;
}

function isAlreadyPublished(err) {
  return matches(ALREADY_PUBLISHED, text(err));
}

/** One line naming the failure: pnpm's error code and message when present. */
function reason(err) {
  const s = text(err);
  const code = /"code"\s*:\s*"([A-Za-z0-9_]+)"/.exec(s);
  const message = /"message"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(s);
  let line;
  if (code || message) {
    line = [code && code[1], message && message[1]].filter(Boolean).join(": ");
  } else {
    const stderr = err && err.stderr != null ? String(err.stderr).trim() : "";
    line =
      stderr.split("\n").find((l) => l.trim()) ||
      (err && err.message) ||
      String(err);
  }
  line = line.replace(/\s+/g, " ").trim();
  return line.length > 240 ? line.slice(0, 237) + "..." : line;
}

function envInt(name, fallback) {
  const raw = process.env[name];
  if (raw == null || raw === "") return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** Exponential backoff from baseMs, capped at maxDelayMs, with ±20 % jitter. */
function delayFor(failedAttempts, baseMs, maxDelayMs, random) {
  const nominal = Math.min(maxDelayMs, baseMs * 2 ** (failedAttempts - 1));
  return Math.round(nominal * (0.8 + 0.4 * random()));
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs `attempt` (sync or async) until it returns, a refusal is thrown, or the
 * attempts run out. Returns what the successful attempt returned. Throws the
 * last error when giving up. When the registry says the version exists after an
 * attempt that may have reached it, throws an Error with
 * `publishedByEarlierAttempt: true` so the caller can count the publish as done.
 *
 * Settings: PUBLISH_RETRY_ATTEMPTS (default 6) and PUBLISH_RETRY_BASE_MS
 * (default 5000) in the environment, or the options of the same name.
 */
async function publishWithRetry(attempt, options = {}) {
  const {
    name = "package",
    log = console.error,
    attempts = envInt("PUBLISH_RETRY_ATTEMPTS", DEFAULT_ATTEMPTS),
    baseMs = envInt("PUBLISH_RETRY_BASE_MS", DEFAULT_BASE_MS),
    maxDelayMs = DEFAULT_MAX_DELAY_MS,
    sleep = defaultSleep,
    random = Math.random,
  } = options;

  let uploadMayHaveLanded = false;
  for (let n = 1; ; n++) {
    try {
      return await attempt();
    } catch (err) {
      if (uploadMayHaveLanded && isAlreadyPublished(err)) {
        const done = new Error(
          `${name}: the registry reports this version as published; ` +
            `an earlier attempt's upload was accepted although its response failed (${reason(err)})`,
        );
        done.publishedByEarlierAttempt = true;
        done.cause = err;
        throw done;
      }
      const kind = classify(err);
      if (kind === null || n >= attempts) throw err;
      if (kind === "transient") uploadMayHaveLanded = true;

      const delay = delayFor(n, baseMs, maxDelayMs, random);
      log(
        `${name}: pnpm publish failed (${reason(err)}); ` +
          (kind === "signing"
            ? "nothing was uploaded"
            : "the upload may not have reached the registry") +
          `; retrying in ${Math.round(delay / 1000)} s (attempt ${n + 1} of ${attempts})`,
      );
      await sleep(delay);
    }
  }
}

module.exports = {
  DEFAULT_ATTEMPTS,
  DEFAULT_BASE_MS,
  DEFAULT_MAX_DELAY_MS,
  classify,
  isAlreadyPublished,
  reason,
  delayFor,
  publishWithRetry,
};
