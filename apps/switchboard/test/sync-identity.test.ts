import type { IRenown } from "@renown/sdk/node";
import type { ILogger } from "document-model";
import { describe, expect, it, vi } from "vitest";
import { renownJwtHandler, syncRefusalLogger } from "../src/server.mjs";

function stubLogger() {
  const logger = {
    verbose: vi.fn(),
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: vi.fn(),
  };
  logger.child.mockReturnValue(logger);
  return logger;
}

describe("the switchboard's outgoing sync identity", () => {
  it("bears the Renown user, for the URL it is sent to", async () => {
    const getBearerToken = vi.fn().mockResolvedValue("jwt");
    const renown = {
      user: { address: "0xuser" },
      getBearerToken,
    } as unknown as IRenown;

    const handler = renownJwtHandler(renown);

    expect(await handler?.("http://peer/graphql/r")).toBe("jwt");
    expect(getBearerToken).toHaveBeenCalledWith({
      expiresIn: 10,
      aud: "http://peer/graphql/r",
    });
  });

  it("goes anonymous with no user signed in, and without Renown", async () => {
    const getBearerToken = vi.fn();
    const renown = { user: undefined, getBearerToken } as unknown as IRenown;

    expect(await renownJwtHandler(renown)?.("http://peer/graphql/r")).toBe(
      undefined,
    );
    expect(getBearerToken).not.toHaveBeenCalled();
    expect(renownJwtHandler(null)).toBeUndefined();
  });

  it("warns of a refusal once per remote and reason, then logs repeats at debug", () => {
    const logger = stubLogger();
    const onRefused = syncRefusalLogger(logger as unknown as ILogger);

    onRefused("http://a/graphql/r", { status: 401, reason: "expired" });
    onRefused("http://a/graphql/r", { status: 401, reason: "expired" });
    onRefused("http://b/graphql/r", { status: 403 });
    onRefused("http://a/graphql/r", { status: 403 });

    const warned: unknown[][] = logger.warn.mock.calls.map((call: unknown[]) =>
      call.slice(1),
    );
    expect(warned).toEqual([
      ["http://a/graphql/r", 401, " (expired)"],
      ["http://b/graphql/r", 403, ""],
      ["http://a/graphql/r", 403, ""],
    ]);
    expect(logger.debug).toHaveBeenCalledTimes(1);
  });
});
