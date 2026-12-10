import type { ISyncManager } from "@powerhousedao/reactor";
import { describe, expect, it, vi } from "vitest";
import {
  RemoteDriveError,
  syncRemoteDrive,
} from "../src/sync-remote-drive.mjs";

const URL_ = "http://labs.test/d/drive-1";

/** `again`: what the refusal handler answers, whether the next bearer differs. */
function deps(responses: Response[], again = true) {
  const fetchFn = vi.fn(() => Promise.resolve(responses.shift()!));
  const tokens = ["named", "nameless"];
  return {
    fetchFn,
    jwtHandler: vi.fn(() => Promise.resolve(tokens.shift())),
    onRefused: vi.fn(() => again),
    syncManager: { list: () => [] } as unknown as ISyncManager,
    client: { get: () => Promise.reject(new Error("Document not found")) },
  };
}

describe("asking a remote for its drive", () => {
  it("reports a refused bearer and asks once more with a fresh one", async () => {
    const d = deps([
      new Response(null, { status: 401 }),
      new Response(null, { status: 404 }),
    ]);

    const attempt = syncRemoteDrive(d, URL_);

    await expect(attempt).rejects.toThrow('holds the drive "drive-1"');
    expect(d.onRefused).toHaveBeenCalledWith(URL_, { status: 401 });
    const sent = d.fetchFn.mock.calls.map(
      (call) => (call as unknown as [string, RequestInit])[1].headers,
    );
    expect(sent).toEqual([
      { Authorization: "Bearer named" },
      { Authorization: "Bearer nameless" },
    ]);
  });

  it("passes the refusal's reason on, and asks no more when the next bearer would be the same", async () => {
    const refused = () =>
      new Response(JSON.stringify({ reason: "audience-mismatch" }), {
        status: 401,
      });
    const d = deps([refused(), refused()], false);

    const attempt = syncRemoteDrive(d, URL_);

    await expect(attempt).rejects.toBeInstanceOf(RemoteDriveError);
    await expect(attempt).rejects.toThrow("HTTP 401");
    expect(d.onRefused).toHaveBeenCalledWith(URL_, {
      status: 401,
      reason: "audience-mismatch",
    });
    expect(d.fetchFn).toHaveBeenCalledTimes(1);
  });
});
