import type { IRenown } from "@renown/sdk/node";
import type { ILogger } from "document-model";
import { appKeyPath, newAppKey } from "@powerhousedao/shared/clis/app-identity";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { switchboardConfigSchema } from "../src/config/schema.js";
import {
  dataFolderSyncSession,
  outgoingSyncSigner,
  renownJwtHandler,
  syncRefusalLogger,
} from "../src/server.mjs";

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

  it("signs as the project's app key only when sync.session names it", async () => {
    const root = mkdtempSync(join(tmpdir(), "switchboard-sync-session-"));
    const previous = process.env.PH_IDENTITY_HOME;
    process.env.PH_IDENTITY_HOME = join(root, "home");
    try {
      const renown = { url: "https://renown.test", switchboardUrl: undefined };
      const logger = stubLogger();
      const project = join(root, "project");
      const key = newAppKey();
      mkdirSync(join(project, ".ph"), { recursive: true });
      writeFileSync(appKeyPath(project), JSON.stringify(key));
      const config = (sync: object) =>
        switchboardConfigSchema.parse({
          storage: { userDataDir: join(root, "studio") },
          sync,
        });

      expect(
        dataFolderSyncSession(config({}), renown, logger as never),
      ).toBeUndefined();

      const session = dataFolderSyncSession(
        config({ session: "data-folder", projectDir: project }),
        renown,
        logger as never,
      );
      expect(session).toBeDefined();
      // The founding key is approved at the switchboard's Renown, labelled sync.
      const started = session!.startApproval({
        host: "https://labs.example/d/app",
      });
      expect(started).toMatchObject({ label: "sync", appDid: key.did });
      const page = new URL(started.approvalUrl!);
      expect(page.origin + page.pathname).toBe("https://renown.test/console");
      expect(page.searchParams.get("connect")).toBe(key.did);
      // Unapproved, it mints nothing: the sync goes anonymous.
      expect(
        await session!.jwtHandler("https://labs.example/graphql/r"),
      ).toBeUndefined();
      expect(
        (logger.info.mock.calls as unknown[][]).some(([message]) =>
          String(message).startsWith("Outgoing sync signs as the app key of"),
        ),
      ).toBe(true);
    } finally {
      if (previous === undefined) delete process.env.PH_IDENTITY_HOME;
      else process.env.PH_IDENTITY_HOME = previous;
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("refuses sync.session on a reactor whose channels its caller built, and signs the switchboard's own", () => {
    const root = mkdtempSync(join(tmpdir(), "switchboard-sync-signer-"));
    try {
      const renown = { url: "https://renown.test", switchboardUrl: undefined };
      const logger = stubLogger() as unknown as ILogger;
      const config = (sync: object) =>
        switchboardConfigSchema.parse({
          storage: { userDataDir: join(root, "studio") },
          sync,
        });
      const session = config({ session: "data-folder", projectDir: root });
      const reactor = {} as never;

      // Its approval would report approved while those channels sign anonymously.
      expect(() =>
        outgoingSyncSigner({ reactor }, session, renown, null, logger),
      ).toThrow(/given a reactor whose channels its caller built/);
      expect(
        outgoingSyncSigner({ reactor }, config({}), renown, null, logger),
      ).toEqual({ jwtHandler: undefined });

      // On the channels it builds, the session signs them and is approved.
      const own = outgoingSyncSigner({}, session, renown, null, logger);
      expect(own.session).toBeDefined();
      expect(own.jwtHandler).toBe(own.session!.jwtHandler);

      // A launcher's handler wins: no session to approve.
      const launcher = vi.fn();
      expect(
        outgoingSyncSigner(
          { reactor, syncJwtHandler: launcher },
          session,
          renown,
          null,
          logger,
        ),
      ).toEqual({ jwtHandler: launcher });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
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
