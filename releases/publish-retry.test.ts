import { afterEach, describe, expect, test } from "bun:test";
import {
  classify,
  delayFor,
  isAlreadyPublished,
  publishWithRetry,
  reason,
} from "./publish-retry.cjs";

type ExecError = Error & { status?: number; stdout?: Buffer; stderr?: Buffer };

// What execSync throws when `pnpm publish --json` exits 1: pnpm's JSON on stdout.
function pnpmError(code: string, message: string, stderr = ""): ExecError {
  const err = new Error(
    'Command failed: pnpm publish "packages/x" --json --tag=next --no-git-checks',
  ) as ExecError;
  err.status = 1;
  err.stdout = Buffer.from(JSON.stringify({ error: { code, message } }));
  err.stderr = Buffer.from(stderr);
  return err;
}

const SIGSTORE_500 =
  "failed to sign the provenance statement with sigstore: Signing error: Failed to create DSSE Rekor entry: " +
  'API error: failed to create DSSE entry: 500 Internal Server Error - {"code":500,"message":"unexpected result from transparency log"}';

function signing(): ExecError {
  return pnpmError("ERR_PNPM_PROVENANCE_SIGN", SIGSTORE_500);
}

function registry503(): ExecError {
  return pnpmError(
    "ERR_PNPM_FETCH_503",
    "GET https://registry.npmjs.org/-/npm/v1/...: Service Unavailable - 503",
  );
}

function forbidden(): ExecError {
  return pnpmError(
    "ERR_PNPM_FETCH_403",
    "PUT https://registry.npmjs.org/@powerhousedao%2Fx: Forbidden - 403",
  );
}

function conflict(): ExecError {
  return pnpmError(
    "ERR_PNPM_FETCH_403",
    "You cannot publish over the previously published versions: 6.4.0-next.13.",
  );
}

// A harness that fails `failures` times with the given errors and then returns.
function attempts(failures: Error[], result = Buffer.from('{"id":"x@1"}')) {
  let calls = 0;
  const fn = () => {
    const i = calls++;
    if (i < failures.length) throw failures[i];
    return result;
  };
  return { fn, calls: () => calls };
}

function harness() {
  const delays: number[] = [];
  const logs: string[] = [];
  return {
    delays,
    logs,
    options: {
      name: "@powerhousedao/x",
      log: (line: string) => logs.push(line),
      sleep: async (ms: number) => {
        delays.push(ms);
      },
      random: () => 0.5, // jitter factor exactly 1
      attempts: 6,
      baseMs: 5_000,
    },
  };
}

const savedEnv = { ...process.env };
afterEach(() => {
  delete process.env.PUBLISH_RETRY_ATTEMPTS;
  delete process.env.PUBLISH_RETRY_BASE_MS;
  for (const k of ["PUBLISH_RETRY_ATTEMPTS", "PUBLISH_RETRY_BASE_MS"]) {
    if (savedEnv[k] !== undefined) process.env[k] = savedEnv[k];
  }
});

describe("classify", () => {
  test("a Sigstore signing failure is a signing failure", () => {
    expect(classify(signing())).toBe("signing");
  });

  test("registry 5xx, 429 and dropped connections are transient", () => {
    expect(classify(registry503())).toBe("transient");
    expect(
      classify(pnpmError("ERR_PNPM_FETCH_429", "Too Many Requests - 429")),
    ).toBe("transient");
    const net = new Error(
      "request to https://registry.npmjs.org failed, reason: ETIMEDOUT",
    );
    expect(classify(net)).toBe("transient");
    expect(classify(new Error("fetch failed"))).toBe("transient");
    expect(classify(pnpmError("E503", "503 Service Unavailable"))).toBe(
      "transient",
    );
  });

  test("refusals are not retried", () => {
    expect(classify(forbidden())).toBeNull();
    expect(
      classify(pnpmError("ERR_PNPM_FETCH_404", "Not Found - 404")),
    ).toBeNull();
    expect(classify(pnpmError("E402", "Payment Required"))).toBeNull();
    expect(
      classify(
        new Error("ENEEDAUTH This command requires you to be logged in"),
      ),
    ).toBeNull();
    expect(
      classify(pnpmError("ERR_PNPM_GIT_UNCLEAN", "Unclean working tree")),
    ).toBeNull();
    expect(classify(null)).toBeNull();
  });

  test("a version that already exists is recognised", () => {
    expect(isAlreadyPublished(conflict())).toBe(true);
    expect(isAlreadyPublished(pnpmError("EPUBLISHCONFLICT", "conflict"))).toBe(
      true,
    );
    expect(isAlreadyPublished(forbidden())).toBe(false);
  });
});

describe("reason", () => {
  test("names pnpm's code and message", () => {
    const r = reason(signing());
    expect(
      r.startsWith(
        "ERR_PNPM_PROVENANCE_SIGN: failed to sign the provenance statement",
      ),
    ).toBe(true);
    expect(r.length).toBeLessThanOrEqual(240);
  });

  test("falls back to stderr, then the error message", () => {
    const err = new Error("Command failed: pnpm publish") as ExecError;
    err.stdout = Buffer.from("not json at all");
    err.stderr = Buffer.from("\n ERR_PNPM_SOMETHING  boom\nmore");
    expect(reason(err)).toBe("ERR_PNPM_SOMETHING boom");
    expect(reason(new Error("plain"))).toBe("plain");
  });
});

describe("delayFor", () => {
  test("doubles from the base and caps at the maximum", () => {
    const d = (n: number) => delayFor(n, 5_000, 60_000, () => 0.5);
    expect([1, 2, 3, 4, 5, 6].map(d)).toEqual([
      5_000, 10_000, 20_000, 40_000, 60_000, 60_000,
    ]);
  });

  test("jitters by ±20 %", () => {
    expect(delayFor(1, 10_000, 60_000, () => 0)).toBe(8_000);
    expect(delayFor(1, 10_000, 60_000, () => 1)).toBe(12_000);
  });
});

describe("publishWithRetry", () => {
  test("returns the first attempt's output when it succeeds", async () => {
    const h = harness();
    const a = attempts([]);
    const out = await publishWithRetry(a.fn, h.options);
    expect(out.toString()).toBe('{"id":"x@1"}');
    expect(a.calls()).toBe(1);
    expect(h.delays).toEqual([]);
    expect(h.logs).toEqual([]);
  });

  test("retries signing failures with growing delays and says nothing was uploaded", async () => {
    const h = harness();
    const a = attempts([signing(), signing(), signing()]);
    await publishWithRetry(a.fn, h.options);
    expect(a.calls()).toBe(4);
    expect(h.delays).toEqual([5_000, 10_000, 20_000]);
    expect(h.logs).toHaveLength(3);
    expect(h.logs[0]).toContain(
      "@powerhousedao/x: pnpm publish failed (ERR_PNPM_PROVENANCE_SIGN",
    );
    expect(h.logs[0]).toContain(
      "nothing was uploaded; retrying in 5 s (attempt 2 of 6)",
    );
    expect(h.logs[2]).toContain("(attempt 4 of 6)");
  });

  test("retries a registry failure and says the upload may not have landed", async () => {
    const h = harness();
    const a = attempts([registry503()]);
    await publishWithRetry(a.fn, h.options);
    expect(a.calls()).toBe(2);
    expect(h.logs[0]).toContain("the upload may not have reached the registry");
  });

  test("throws a refusal at once, without sleeping", async () => {
    const h = harness();
    const a = attempts([forbidden()]);
    await expect(publishWithRetry(a.fn, h.options)).rejects.toThrow(
      "Command failed",
    );
    expect(a.calls()).toBe(1);
    expect(h.delays).toEqual([]);
    expect(h.logs).toEqual([]);
  });

  test("gives up after the configured attempts and throws the last error", async () => {
    const h = harness();
    const errors = [
      signing(),
      signing(),
      signing(),
      signing(),
      signing(),
      signing(),
      signing(),
    ];
    const a = attempts(errors);
    const thrown = await publishWithRetry(a.fn, h.options).catch((e) => e);
    expect(thrown).toBe(errors[5]);
    expect(a.calls()).toBe(6);
    expect(h.delays).toEqual([5_000, 10_000, 20_000, 40_000, 60_000]);
    expect(h.logs).toHaveLength(5);
  });

  test("a conflict after a failure that may have reached the registry counts as published", async () => {
    const h = harness();
    const a = attempts([registry503(), conflict()]);
    const thrown = await publishWithRetry(a.fn, h.options).catch((e) => e);
    expect(thrown.publishedByEarlierAttempt).toBe(true);
    expect(thrown.message).toContain(
      "@powerhousedao/x: the registry reports this version as published",
    );
    expect(thrown.cause).toBeDefined();
    expect(a.calls()).toBe(2);
  });

  test("a conflict after signing failures only is a real conflict", async () => {
    const h = harness();
    const c = conflict();
    const a = attempts([signing(), c]);
    const thrown = await publishWithRetry(a.fn, h.options).catch((e) => e);
    expect(thrown).toBe(c);
    expect(thrown.publishedByEarlierAttempt).toBeUndefined();
  });

  test("accepts an async attempt", async () => {
    const h = harness();
    let calls = 0;
    const fn = async () => {
      if (calls++ === 0) throw signing();
      return "ok";
    };
    expect(await publishWithRetry(fn, h.options)).toBe("ok");
    expect(calls).toBe(2);
  });

  test("reads attempts and base delay from the environment", async () => {
    process.env.PUBLISH_RETRY_ATTEMPTS = "2";
    process.env.PUBLISH_RETRY_BASE_MS = "1000";
    const delays: number[] = [];
    const a = attempts([signing(), signing()]);
    const thrown = await publishWithRetry(a.fn, {
      log: () => {},
      sleep: async (ms: number) => {
        delays.push(ms);
      },
      random: () => 0.5,
    }).catch((e) => e);
    expect(a.calls()).toBe(2);
    expect(delays).toEqual([1_000]);
    expect(thrown.stdout.toString()).toContain("ERR_PNPM_PROVENANCE_SIGN");
  });

  test("ignores malformed environment settings", async () => {
    process.env.PUBLISH_RETRY_ATTEMPTS = "zero";
    const a = attempts([signing(), signing(), signing()]);
    await publishWithRetry(a.fn, {
      log: () => {},
      sleep: async () => {},
      random: () => 0.5,
    });
    expect(a.calls()).toBe(4);
  });
});
