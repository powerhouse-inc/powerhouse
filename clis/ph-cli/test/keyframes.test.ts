import type {
  KeyframeCleanupRun,
  KeyframeReclaim,
} from "@powerhousedao/reactor";
import { KEYFRAME_ADMIN_OPERATIONS } from "@powerhousedao/reactor";
import { describe, expect, it, vi } from "vitest";
import {
  executeKeyframesAction,
  formatBytes,
  keyframesEndpoint,
  keyframesRequest,
  runReport,
  type KeyframesCommandArgs,
  type KeyframesRequest,
} from "../src/services/keyframes.js";

function runOf(
  overrides: Partial<KeyframeCleanupRun> = {},
): KeyframeCleanupRun {
  return {
    id: "run-1",
    dryRun: true,
    state: "done",
    startedAtUtcMs: 1,
    finishedAtUtcMs: 2,
    documentsTotal: 2,
    documentsSeen: 2,
    parked: false,
    totals: {
      streams: 2,
      rows: 10,
      bytes: 2048,
      removableRows: 6,
      removableBytes: 1024,
      removedRows: 0,
      removedBytes: 0,
    },
    types: [
      {
        documentType: "a/b",
        keep: 2,
        interval: 10,
        streams: 2,
        rows: 10,
        bytes: 2048,
        removableRows: 6,
        removableBytes: 1024,
        removedRows: 0,
        removedBytes: 0,
      },
    ],
    reasons: [{ reason: "beyond-keep", rows: 6, bytes: 1024 }],
    topStreams: [
      {
        documentId: "doc-1",
        documentType: "a/b",
        scope: "global",
        branch: "main",
        reason: "beyond-keep",
        rows: 5,
        bytes: 1024,
        removableRows: 3,
        removableBytes: 512,
      },
    ],
    error: null,
    ...overrides,
  };
}

const RECLAIMED: KeyframeReclaim = {
  state: "done",
  startedAtUtcMs: 1,
  finishedAtUtcMs: 2,
  tableBytesBefore: 3 * 1024 ** 3,
  tableBytesAfter: 1024 ** 2,
  durationMs: 5,
  message: "The Keyframe table was rewritten.",
};

function harness(answers: Record<string, unknown[]>) {
  const out: string[] = [];
  const err: string[] = [];
  const request = vi.fn((query: string) => {
    const entry = Object.entries(KEYFRAME_ADMIN_OPERATIONS).find(
      ([, document]) => document === query,
    );
    const queue = answers[entry?.[0] ?? ""];
    if (!queue || queue.length === 0) {
      throw new Error(`unexpected request ${entry?.[0] ?? query}`);
    }
    return Promise.resolve(queue.shift());
  }) as unknown as KeyframesRequest;
  const deps = {
    request,
    output: {
      out: (line: string) => out.push(line),
      err: (line: string) => err.push(line),
    },
    pollIntervalMs: 0,
  };
  const run = (args: Partial<KeyframesCommandArgs>) =>
    executeKeyframesAction(
      { action: "preview", ...args } as KeyframesCommandArgs,
      deps,
    );
  return { out, err, request, run };
}

describe("keyframesEndpoint", () => {
  it("mounts beside /graphql, whatever the trailing slash", () => {
    expect(keyframesEndpoint("http://localhost:4001/graphql")).toBe(
      "http://localhost:4001/graphql/inspection-admin",
    );
    expect(keyframesEndpoint("http://localhost:4001/graphql/")).toBe(
      "http://localhost:4001/graphql/inspection-admin",
    );
    expect(
      keyframesEndpoint("http://localhost:4001/graphql/inspection-admin"),
    ).toBe("http://localhost:4001/graphql/inspection-admin");
  });
});

describe("formatBytes", () => {
  it.each([
    [512, "512 B"],
    [2048, "2.0 KB"],
    [5 * 1024 ** 2, "5.0 MB"],
    [3 * 1024 ** 3, "3.00 GB"],
  ])("%d is %s", (bytes, text) => {
    expect(formatBytes(bytes)).toBe(text);
  });
});

describe("runReport", () => {
  it("states a preview by type, reason and stream", () => {
    const lines = runReport(runOf()).join("\n");

    expect(lines).toContain("Preview: done, 2 of 2 documents");
    expect(lines).toContain("Would remove: 6 (1.0 KB)");
    expect(lines).not.toContain("Removed:");
    expect(lines).toContain("beyond-keep: 6 (1.0 KB)");
    expect(lines).toContain("a/b (interval 10, keep 2)");
    expect(lines).toContain("doc-1 global/main");
  });

  it("states what a real run removed", () => {
    const lines = runReport(
      runOf({
        dryRun: false,
        totals: { ...runOf().totals, removedRows: 6, removedBytes: 1024 },
      }),
    ).join("\n");

    expect(lines).toContain("Removed: 6 (1.0 KB)");
  });
});

describe("executeKeyframesAction", () => {
  it("previews with a dry run and follows it to the end", async () => {
    const { run, request, out, err } = harness({
      startCleanup: [
        {
          inspectionStartKeyframeCleanup: runOf({
            state: "running",
            documentsSeen: 0,
          }),
        },
      ],
      cleanup: [{ inspectionKeyframeCleanup: runOf() }],
    });

    await expect(run({ action: "preview" })).resolves.toBe(0);

    expect(request).toHaveBeenCalledWith(
      KEYFRAME_ADMIN_OPERATIONS.startCleanup,
      { dryRun: true },
    );
    expect(err).toEqual(["0 of 2 documents, 0 removed"]);
    expect(out.join("\n")).toContain("Would remove: 6");
  });

  it("refuses a clean without --yes and sends nothing", async () => {
    const { run, request, err } = harness({});

    await expect(run({ action: "clean" })).resolves.toBe(1);

    expect(request).not.toHaveBeenCalled();
    expect(err.join("\n")).toContain("--yes");
  });

  it("cleans with --yes", async () => {
    const { run, request } = harness({
      startCleanup: [
        { inspectionStartKeyframeCleanup: runOf({ dryRun: false }) },
      ],
    });

    await expect(run({ action: "clean", yes: true })).resolves.toBe(0);

    expect(request).toHaveBeenCalledWith(
      KEYFRAME_ADMIN_OPERATIONS.startCleanup,
      { dryRun: false },
    );
  });

  it("exits 1 on a run that did not finish", async () => {
    const { run, out } = harness({
      startCleanup: [
        {
          inspectionStartKeyframeCleanup: runOf({
            state: "failed",
            error: "store gone",
          }),
        },
      ],
    });

    await expect(run({ action: "preview" })).resolves.toBe(1);

    expect(out.join("\n")).toContain("Error: store gone");
  });

  it("prints JSON with --json", async () => {
    const report = runOf();
    const { run, out } = harness({
      startCleanup: [{ inspectionStartKeyframeCleanup: report }],
    });

    await run({ action: "preview", json: true });

    expect(JSON.parse(out.join("\n"))).toEqual(report);
  });

  it("states the latest run and reclaim", async () => {
    const { run, out } = harness({
      cleanup: [{ inspectionKeyframeCleanup: null }],
      reclaimStatus: [{ inspectionKeyframeReclaim: RECLAIMED }],
    });

    await expect(run({ action: "status" })).resolves.toBe(0);

    const text = out.join("\n");
    expect(text).toContain("No clean-up has run");
    expect(text).toContain("Keyframe table: 3.00 GB to 1.0 MB");
  });

  it("cancels", async () => {
    const { run, request } = harness({
      cancelCleanup: [{ inspectionCancelKeyframeCleanup: true }],
    });

    await expect(run({ action: "cancel" })).resolves.toBe(0);

    expect(request).toHaveBeenCalledWith(
      KEYFRAME_ADMIN_OPERATIONS.cancelCleanup,
    );
  });

  it("reclaims with --yes and follows it", async () => {
    const running = { ...RECLAIMED, state: "running", tableBytesAfter: null };
    const { run, out } = harness({
      reclaim: [{ inspectionReclaimKeyframeSpace: running }],
      reclaimStatus: [{ inspectionKeyframeReclaim: RECLAIMED }],
    });

    await expect(run({ action: "reclaim", yes: true })).resolves.toBe(0);

    expect(out.join("\n")).toContain("Reclaim: done");
  });

  it("exits 0 on a host that only says what to do by hand", async () => {
    const { run, out } = harness({
      reclaim: [
        {
          inspectionReclaimKeyframeSpace: {
            ...RECLAIMED,
            state: "unsupported",
            message: "use pg_repack",
          },
        },
      ],
    });

    await expect(run({ action: "reclaim", yes: true })).resolves.toBe(0);

    expect(out.join("\n")).toContain("use pg_repack");
  });

  it("refuses a reclaim without --yes", async () => {
    const { run, request } = harness({});

    await expect(run({ action: "reclaim" })).resolves.toBe(1);

    expect(request).not.toHaveBeenCalled();
  });

  it("exits 1 on a busy store", async () => {
    const { run } = harness({
      reclaim: [
        {
          inspectionReclaimKeyframeSpace: {
            ...RECLAIMED,
            state: "busy",
            message: "Try again in a quieter moment.",
          },
        },
      ],
    });

    await expect(run({ action: "reclaim", yes: true })).resolves.toBe(1);
  });
});

describe("keyframesRequest", () => {
  const ok = (body: unknown) =>
    Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));

  it("posts the query with the bearer", async () => {
    const fetchImpl = vi.fn(() => ok({ data: { a: 1 } }));
    const request = keyframesRequest(
      "http://host/graphql/inspection-admin",
      "token",
      fetchImpl as unknown as typeof fetch,
    );

    await expect(request("query { a }", { b: 2 })).resolves.toEqual({ a: 1 });

    expect(fetchImpl).toHaveBeenCalledWith(
      "http://host/graphql/inspection-admin",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          authorization: "Bearer token",
        }) as unknown,
        body: JSON.stringify({ query: "query { a }", variables: { b: 2 } }),
      }),
    );
  });

  it("says who may call on a refusal", async () => {
    const request = keyframesRequest("http://host", undefined, (() =>
      ok({
        errors: [{ message: "No", extensions: { code: "FORBIDDEN" } }],
      })) as unknown as typeof fetch);

    await expect(request("query { a }")).rejects.toThrow(
      "must be one of the host's auth admins",
    );
  });

  it("goes once more without aud to a pre-F3g host, never on a named refusal", async () => {
    const authorizations: (string | undefined)[] = [];
    const answers = [
      // A pre-F3g host refuses the aud and names no reason.
      new Response(JSON.stringify({ error: "Verification failed" }), {
        status: 401,
      }),
    ];
    const fetchImpl = vi.fn((_url: string, init: RequestInit) => {
      authorizations.push(
        (init.headers as Record<string, string>).authorization,
      );
      return Promise.resolve(answers.shift() ?? new Response('{"data":{}}'));
    });
    const request = keyframesRequest(
      "http://host/graphql/inspection-admin",
      "named",
      fetchImpl as unknown as typeof fetch,
      () => Promise.resolve("unnamed"),
    );
    await request("query { a }");
    await request("query { a }");
    expect(authorizations).toEqual([
      "Bearer named",
      "Bearer unnamed",
      "Bearer unnamed",
    ]);

    const named = vi.fn(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            reason: "audience-mismatch",
            errors: [{ message: "for another host" }],
          }),
          { status: 401 },
        ),
      ),
    );
    await expect(
      keyframesRequest(
        "http://host/graphql/inspection-admin",
        "named",
        named as unknown as typeof fetch,
        () => Promise.resolve("unnamed"),
      )("query { a }"),
    ).rejects.toThrow("for another host");
    expect(named).toHaveBeenCalledTimes(1);
  });

  /**
   * Follows a preview that runs for `runsMs` at a host on a fake clock, each
   * request taking `stepMs`. A pre-F3g host (`old`) refuses an `aud` as 6.3
   * does; either host refuses a bearer past its `exp` (an old one naming no
   * reason). The login's bearers are minted as Renown's SDK mints them: one
   * that names the host lives an hour, one that names none a minute.
   */
  async function follow(o: { old: boolean; runsMs: number; stepMs: number }) {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const segment = (value: unknown) =>
        Buffer.from(JSON.stringify(value)).toString("base64url");
      const jwt = (claims: Record<string, unknown>) =>
        `${segment({ alg: "ES256" })}.${segment(claims)}.sig`;
      const claimsOf = (token: string) =>
        JSON.parse(
          Buffer.from(token.split(".")[1], "base64url").toString(),
        ) as { aud?: string; exp: number };
      const seconds = () => Math.floor(Date.now() / 1000);
      const start = Date.now();
      const minted = { named: 0, nameless: 0 };
      const mintNamed = () => {
        minted.named += 1;
        return Promise.resolve(
          jwt({ aud: "host", phAud: 1, exp: seconds() + 3600 }),
        );
      };
      const mintNameless = () => {
        minted.nameless += 1;
        return Promise.resolve(jwt({ phAud: 1, exp: seconds() + 60 }));
      };
      const sent: { aud?: string; left: number }[] = [];
      const runOfNow = (state: KeyframeCleanupRun["state"]) =>
        runOf({
          state,
          documentsSeen: Math.floor((Date.now() - start) / 1000),
        });
      const fetchImpl = vi.fn((_url: string, init: RequestInit) => {
        const token = (
          init.headers as Record<string, string>
        ).authorization.slice("Bearer ".length);
        vi.setSystemTime(Date.now() + o.stepMs);
        const claims = claimsOf(token);
        sent.push({ aud: claims.aud, left: claims.exp * 1000 - Date.now() });
        const expired = claims.exp * 1000 <= Date.now();
        if (expired || (o.old && claims.aud !== undefined)) {
          const refusal = o.old
            ? { error: "Verification failed" }
            : { error: "Verification failed", reason: "bad-bearer" };
          return Promise.resolve(
            new Response(JSON.stringify(refusal), { status: 401 }),
          );
        }
        const { query } = JSON.parse(init.body as string) as { query: string };
        const data =
          query === KEYFRAME_ADMIN_OPERATIONS.startCleanup
            ? { inspectionStartKeyframeCleanup: runOfNow("running") }
            : {
                inspectionKeyframeCleanup: runOfNow(
                  Date.now() - start > o.runsMs ? "done" : "running",
                ),
              };
        return Promise.resolve(new Response(JSON.stringify({ data })));
      });
      const out: string[] = [];
      const request = keyframesRequest(
        "http://host/graphql/inspection-admin",
        await mintNamed(),
        fetchImpl as unknown as typeof fetch,
        mintNameless,
        mintNamed,
      );
      const code = await executeKeyframesAction(
        { action: "preview" },
        {
          request,
          output: { out: (line) => out.push(line), err: () => undefined },
          pollIntervalMs: 0,
        },
      );
      return { code, out, sent, minted, tookMs: Date.now() - start };
    } finally {
      vi.useRealTimers();
    }
  }

  it("follows a run at a pre-F3g host for longer than a minute, renewing its nameless bearer", async () => {
    const run = await follow({ old: true, runsMs: 150_000, stepMs: 2_000 });

    expect(run.code).toBe(0);
    expect(run.tookMs).toBeGreaterThan(150_000);
    expect(run.out.join("\n")).toContain("Preview: done");
    // One request named the host; every one after went without aud, alive.
    expect(run.sent[0].aud).toBe("host");
    expect(
      run.sent.slice(1).every((s) => s.aud === undefined && s.left > 0),
    ).toBe(true);
    expect(run.minted.nameless).toBeGreaterThanOrEqual(3);
  });

  it("follows a run at an F3g host for longer than an hour, renewing the bearer that names it", async () => {
    const run = await follow({ old: false, runsMs: 9_000_000, stepMs: 10_000 });

    expect(run.code).toBe(0);
    expect(run.sent.every((s) => s.aud === "host" && s.left > 0)).toBe(true);
    expect(run.minted).toEqual({ named: 3, nameless: 0 });
  });

  it("points at the switch on an answer that is not GraphQL", async () => {
    const request = keyframesRequest("http://host", undefined, (() =>
      Promise.resolve(
        new Response("Not Found", { status: 404 }),
      )) as unknown as typeof fetch);

    await expect(request("query { a }")).rejects.toThrow(
      "INSPECTION_ADMIN_ENABLED",
    );
  });
});
