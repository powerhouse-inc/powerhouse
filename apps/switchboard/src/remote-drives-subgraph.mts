import {
  BaseSubgraph,
  type Context,
  type SubgraphArgs,
} from "@powerhousedao/reactor-api";
import { logAdministration } from "@powerhousedao/shared/processors";
import { childLogger } from "document-model";
import { GraphQLError } from "graphql";
import { gql } from "graphql-tag";
import { RemoteDriveError, type SyncedDrive } from "./sync-remote-drive.mjs";

const logger = childLogger(["switchboard", "administration"]);

export interface RemoteDrivesSubgraphArgs extends SubgraphArgs {
  syncRemoteDrive: (url: string) => Promise<SyncedDrive>;
  unsyncRemoteDrive: (driveId: string) => Promise<boolean>;
}

/**
 * Binds a drive to a remote reactor at runtime, as `remoteDrives` does at
 * start. Instance administration: an operator's, whatever the policy, since
 * it makes this switchboard call out to the URL it is given.
 */
export class RemoteDrivesSubgraph extends BaseSubgraph {
  readonly #syncRemoteDrive: (url: string) => Promise<SyncedDrive>;
  readonly #unsyncRemoteDrive: (driveId: string) => Promise<boolean>;

  constructor(args: RemoteDrivesSubgraphArgs) {
    super(args);
    this.#syncRemoteDrive = args.syncRemoteDrive;
    this.#unsyncRemoteDrive = args.unsyncRemoteDrive;
  }

  #requireOperator(ctx: Context): void {
    if (!this.authorizationService.isOperator(ctx.user?.address)) {
      throw new GraphQLError("Admin access required");
    }
  }

  override name = "remote-drives";
  hasSubscriptions = false;

  override typeDefs = gql`
    "Who held a drive when it was bound; the channel syncs both ways."
    enum SyncDirection {
      "Only the remote reactor."
      pull
      "Only this switchboard."
      push
      "Both."
      both
    }

    "A drive this switchboard syncs with a remote reactor."
    type SyncedDrive {
      driveId: String!
      direction: SyncDirection!
      remoteName: String!
    }

    type Mutation {
      """
      Syncs the drive at url (<reactor>/d/<drive id or slug>) with the reactor
      serving it: pulls a drive only it holds, pushes one only this
      switchboard holds (by id, not slug). Operators only.
      """
      syncDriveWithRemote(url: String!): SyncedDrive!
      """
      Stops syncing a drive with the reactor it was bound to, so it can be
      bound to another. False when it had none. Operators only.
      """
      unsyncDriveFromRemote(driveId: String!): Boolean!
    }
  `;

  override resolvers = {
    Mutation: {
      syncDriveWithRemote: async (
        _parent: unknown,
        args: { url: string },
        ctx: Context,
      ): Promise<SyncedDrive> => {
        this.#requireOperator(ctx);
        try {
          const synced = await this.#syncRemoteDrive(args.url);
          logAdministration(
            logger,
            `synced drive ${synced.driveId} with ${args.url} (${synced.direction})`,
            ctx.user,
          );
          return synced;
        } catch (error) {
          if (error instanceof RemoteDriveError) {
            throw new GraphQLError(error.message);
          }
          throw error;
        }
      },
      unsyncDriveFromRemote: async (
        _parent: unknown,
        args: { driveId: string },
        ctx: Context,
      ): Promise<boolean> => {
        this.#requireOperator(ctx);
        const removed = await this.#unsyncRemoteDrive(args.driveId);
        if (removed) {
          logAdministration(
            logger,
            `stopped syncing drive ${args.driveId}`,
            ctx.user,
          );
        }
        return removed;
      },
    },
  };
}
