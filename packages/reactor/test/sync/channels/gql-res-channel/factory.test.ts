import { describe, expect, it, vi } from "vitest";
import type { ISyncCursorStorage } from "../../../../src/storage/interfaces.js";
import { GqlResponseChannel } from "../../../../src/sync/channels/gql-res-channel.js";
import {
  GqlResponseChannelFactory,
  POLLING_CHANNEL_TYPE,
} from "../../../../src/sync/channels/gql-response-channel-factory.js";
import { createMockLogger } from "../../../factories.js";

const cursorStorage: ISyncCursorStorage = {
  list: vi.fn().mockResolvedValue([]),
  get: vi.fn(),
  upsert: vi.fn().mockResolvedValue(undefined),
  remove: vi.fn(),
};

describe("GqlResponseChannelFactory", () => {
  it("builds a response channel for a polling config", () => {
    const factory = new GqlResponseChannelFactory(createMockLogger());

    const channel = factory.instance(
      "id",
      "remote",
      { type: POLLING_CHANNEL_TYPE, parameters: {} },
      cursorStorage,
    );

    expect(channel).toBeInstanceOf(GqlResponseChannel);
  });

  it("refuses a config of another type rather than answering it with a channel nobody polls", () => {
    const factory = new GqlResponseChannelFactory(createMockLogger());

    expect(() =>
      factory.instance(
        "id",
        "remote-drive-abc",
        { type: "gql", parameters: { url: "http://peer/graphql/r" } },
        cursorStorage,
      ),
    ).toThrow(
      'GqlResponseChannelFactory builds only "polling" channels, which a peer opens by polling; it was asked for "gql" (remote "remote-drive-abc")',
    );
  });
});
