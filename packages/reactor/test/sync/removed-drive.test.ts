import { driveDocumentModelModule } from "@powerhousedao/shared/document-drive";
import { withSignaturePolicy } from "@powerhousedao/shared/document-model";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DriveCollectionId } from "../../src/cache/operation-index-types.js";
import { ReactorBuilder } from "../../src/core/reactor-builder.js";
import type { InProcessReactorModule } from "../../src/core/types.js";
import { JobStatus } from "../../src/shared/types.js";
import type { IChannelFactory } from "../../src/sync/interfaces.js";
import { SyncBuilder } from "../../src/sync/sync-builder.js";
import { TestChannel } from "./channels/test-channel.js";

/** A browser removes a synced drive and is asked to add it again. */
const DRIVE = "removed-drive";
/** A drive too: drives can hold drives. */
const CHILD = "document-in-it";
const COLLECTION = DriveCollectionId.forDrive(DRIVE);
const CHANNEL = { type: "internal", parameters: {} };
const FILTER = { documentId: [], scope: [], branch: "main" };
const FORGET = { forgetRemovedDrive: true };

const document = (id: string, name: string) => {
  const created = driveDocumentModelModule.utils.createDocument({
    global: { name, icon: null, nodes: [] },
  });
  return withSignaturePolicy(created, "legacy", { id });
};

/** The names of the drive and its document, as this reactor serves them. */
const served = ({ reactor }: InProcessReactorModule) =>
  Promise.all(
    [DRIVE, CHILD].map(async (id) => {
      const found = (await reactor.get(id, { branch: "main" })) as unknown as {
        state: { global: { name: string } };
      };
      return found.state.global.name;
    }),
  );

const settled = ({ reactor }: InProcessReactorModule, { id }: { id: string }) =>
  vi.waitFor(
    async () =>
      expect((await reactor.getJobStatus(id)).status).toBe(
        JobStatus.READ_READY,
      ),
    { timeout: 10_000 },
  );

describe("adding a drive again that was removed here", () => {
  let server: InProcessReactorModule;
  let browser: InProcessReactorModule;
  const sent: string[] = [];

  beforeEach(async () => {
    sent.length = 0;
    const channels = new Map<string, TestChannel>();
    const peers: Record<string, string> = { toBrowser: "toServer" };
    const factory: IChannelFactory = {
      instance(id, name, _config, cursors) {
        const channel = new TestChannel(id, name, cursors, (envelope) => {
          for (const { operation } of envelope.operations ?? [])
            sent.push(`${name}:${operation.action.type}`);
          const peer = peers[name] ?? "toBrowser";
          channels.get(peer)?.receive(envelope);
        });
        channels.set(name, channel);
        return channel;
      },
    };
    const build = () =>
      new ReactorBuilder()
        .withDocumentModelSources([driveDocumentModelModule as never])
        .withSync(new SyncBuilder().withChannelFactory(factory))
        .buildModule();
    [server, browser] = await Promise.all([build(), build()]);

    await server.syncModule!.syncManager.add(
      "toBrowser",
      COLLECTION,
      CHANNEL,
      FILTER,
    );
    await browser.syncModule!.syncManager.add(
      "toServer",
      COLLECTION,
      CHANNEL,
      FILTER,
      FORGET,
    );
    await settled(
      server,
      await server.reactor.create(document(DRIVE, "Atlas")),
    );
    await settled(
      server,
      await server.reactor.create(document(CHILD, "Notes")),
    );
    await settled(
      server,
      await server.reactor.addRelationship(DRIVE, CHILD, "child"),
    );
    await vi.waitFor(
      async () => expect(await served(browser)).toEqual(["Atlas", "Notes"]),
      { timeout: 10_000 },
    );

    // As Connect removes a drive: the sync first, then what it holds.
    await browser.syncModule!.syncManager.remove("toServer");
    await settled(browser, await browser.reactor.deleteDocument(CHILD));
    await settled(browser, await browser.reactor.deleteDocument(DRIVE));
    await expect(served(browser)).rejects.toThrow();
    sent.length = 0;
  });

  afterEach(() => {
    server.reactor.kill();
    browser.reactor.kill();
  });

  it("brings the drive and its documents back, and sends no deletion", async () => {
    await browser.syncModule!.syncManager.add(
      "toServer",
      COLLECTION,
      CHANNEL,
      FILTER,
      FORGET,
    );
    // The server hands its history to a browser that connects anew.
    await server.syncModule!.syncManager.remove("toBrowser");
    await server.syncModule!.syncManager.add(
      "toBrowser",
      COLLECTION,
      CHANNEL,
      FILTER,
    );

    await vi.waitFor(
      async () => expect(await served(browser)).toEqual(["Atlas", "Notes"]),
      { timeout: 10_000 },
    );
    expect(await served(server)).toEqual(["Atlas", "Notes"]);
    expect(sent.filter((entry) => entry.includes("DELETE"))).toEqual([]);

    // Both write to it again.
    await settled(
      browser,
      await browser.reactor.execute(DRIVE, "main", [
        driveDocumentModelModule.actions.setDriveName({ name: "Atlas 2" }),
      ]),
    );
    await vi.waitFor(
      async () => expect(await served(server)).toEqual(["Atlas 2", "Notes"]),
      { timeout: 10_000 },
    );
  }, 60_000);

  it("leaves a document alone that another drive still holds", async () => {
    const { reactor, syncModule } = browser;
    await settled(browser, await reactor.create(document("other", "Other")));
    await settled(browser, await reactor.create(document("shared", "Shared")));
    await settled(
      browser,
      await reactor.addRelationship("other", "shared", "child"),
    );
    await syncModule!.syncManager.add(
      "toServer",
      COLLECTION,
      CHANNEL,
      FILTER,
      FORGET,
    );
    for (const id of ["other", "shared"])
      await expect(reactor.get(id, { branch: "main" })).resolves.toBeDefined();
  });

  it("sends the deletion on without the option, as a server has to", async () => {
    await browser.syncModule!.syncManager.add(
      "toServer",
      COLLECTION,
      CHANNEL,
      FILTER,
    );
    await vi.waitFor(() => expect(sent).toContain("toServer:DELETE_DOCUMENT"));
  });
});
