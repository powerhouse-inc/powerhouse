import type { ILogger } from "document-model";
import type { ISyncCursorStorage } from "../../storage/interfaces.js";
import type { IChannel, IChannelFactory } from "../interfaces.js";
import type { ChannelConfig } from "../types.js";
import { GqlResponseChannel } from "./gql-res-channel.js";

/**
 * The {@link ChannelConfig.type} a GqlResponseChannel is created from.
 *
 * A response channel is never configured by this reactor: it is registered by
 * the peer that polls it, over the `registerChannel` mutation, whose resolver
 * (`packages/reactor-api`) writes exactly this type. Named here so
 * {@link CompositeChannelFactory} registration for the SWITCHBOARD scheme
 * routes the configs that actually arrive.
 */
export const POLLING_CHANNEL_TYPE = "polling";

/**
 * Factory for creating GqlResponseChannel instances.
 *
 * Builds only {@link POLLING_CHANNEL_TYPE} and refuses any other type: a
 * response channel is passive, so answering a `gql` config with one would
 * leave a remote nobody polls while it reads as added.
 */
export class GqlResponseChannelFactory implements IChannelFactory {
  readonly channelTypes = [POLLING_CHANNEL_TYPE];
  private readonly logger: ILogger;

  constructor(logger: ILogger) {
    this.logger = logger;
  }

  /** @throws Error if `config.type` is not {@link POLLING_CHANNEL_TYPE} */
  instance(
    remoteId: string,
    remoteName: string,
    config: ChannelConfig,
    cursorStorage: ISyncCursorStorage,
  ): IChannel {
    if (config.type !== POLLING_CHANNEL_TYPE) {
      throw new Error(
        `GqlResponseChannelFactory builds only "${POLLING_CHANNEL_TYPE}" channels, which a peer opens by polling; it was asked for "${config.type}" (remote "${remoteName}"). An active remote needs a "gql" request channel factory on this reactor.`,
      );
    }
    return new GqlResponseChannel(
      this.logger,
      remoteId,
      remoteName,
      cursorStorage,
    );
  }
}
