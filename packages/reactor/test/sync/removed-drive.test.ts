import { driveDocumentModelModule } from "@powerhousedao/shared/document-drive";
import { withSignaturePolicy } from "@powerhousedao/shared/document-model";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DriveCollectionId } from "../../src/cache/operation-index-types.js";
import { ReactorBuilder } from "../../src/core/reactor-builder.js";
import type { InProcessReactorModule } from "../../src/core/types.js";
import { JobStatus } from "../../src/shared/types.js";
import { isDriveRemovedHereError } from "../../src/sync/errors.js";
import type { IChannelFactory } from "../../src/sync/interfaces.js";
import { SyncBuilder } from "../../src/sync/sync-builder.js";
import { TestChannel } from "./channels/test-channel.js";

/** A browser removes a synced drive and is asked to add it again. */
const DRIVE = "removed-drive";
const COLLECTION = DriveCollectionId.forDrive(DRIVE);
const CHANNEL = { type: "internal", parameters: {} };
const FILTER = { documentId: [], scope: [], branch: "main" };
const REFUSE = { refuseRemovedDrive: true };

const names = async ({ reactor }: InProcessReactorModule) => {
  const drive = (await reactor.get(DRIVE, { branch: "main" })) as unknown as {
    state: { global: { name: string } };
  };
  return drive.state.global.name;
};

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
      REFUSE,
    );
    await server.reactor.create(
      withSignaturePolicy(
        driveDocumentModelModule.utils.createDocument(),
        "legacy",
        { id: DRIVE },
      ),
    );
    await vi.waitFor(() => names(browser), { timeout: 10_000 });

    await browser.syncModule!.syncManager.remove("toServer");
    const job = await browser.reactor.deleteDocument(DRIVE);
    await vi.waitFor(
      async () =>
        expect((await browser.reactor.getJobStatus(job.id)).status).toBe(
          JobStatus.READ_READY,
        ),
      { timeout: 10_000 },
    );
    sent.length = 0;
  });

  afterEach(() => {
    server.reactor.kill();
    browser.reactor.kill();
  });

  it("is refused, so the deletion never reaches the server", async () => {
    const { syncManager } = browser.syncModule!;
    await expect(
      syncManager.add("again", COLLECTION, CHANNEL, FILTER, REFUSE),
    ).rejects.toSatisfy(isDriveRemovedHereError);
    await new Promise((resolve) => setTimeout(resolve, 500));

    expect(syncManager.list()).toEqual([]);
    expect(sent).toEqual([]);
    await expect(names(server)).resolves.toBeDefined();
  });

  it("is allowed without the option: a server hands its deletions on", async () => {
    const { syncManager } = browser.syncModule!;
    await syncManager.add("again", COLLECTION, CHANNEL, FILTER);
    expect(syncManager.list().map(({ meta }) => meta.name)).toEqual(["again"]);
  });
});
