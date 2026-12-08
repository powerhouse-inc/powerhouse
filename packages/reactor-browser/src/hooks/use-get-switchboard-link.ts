import {
  DriveCollectionId,
  type GqlRequestChannel,
} from "@powerhousedao/reactor";
import type { PHDocument } from "@powerhousedao/shared/document-model";
import { useMemo } from "react";
import { isDefined } from "remeda";
import { bearerTargetOf } from "../graphql-client/auth.js";
import { buildDocumentSubgraphUrl } from "../utils/index.js";
import { useRenown, useSyncList, useUser } from "./connect.js";
import { useDocumentModelModuleById } from "./document-model-modules.js";
import { useSelectedDriveSafe } from "./selected-drive.js";

/**
 * Hook that returns a function to generate a document's switchboard URL.
 * Only returns a function for documents in remote drives.
 * Returns null for local drives or when the document/drive cannot be determined.
 *
 * The returned function generates a fresh bearer token and builds the switchboard URL
 * with authentication when called.
 *
 * @param document - The document to create a switchboard URL generator for
 * @returns An async function that returns the switchboard URL, or null if not applicable
 */
export function useGetSwitchboardLink(
  document: PHDocument | undefined,
): (() => Promise<string>) | null {
  const [drive] = useSelectedDriveSafe();
  const remotes = useSyncList();
  const documentModelModule = useDocumentModelModuleById(
    document?.header.documentType,
  );
  const isRemoteDrive = useMemo(() => {
    if (!isDefined(drive)) return false;

    return remotes.some((remote) =>
      remote.meta.collectionId.equals(
        DriveCollectionId.forDrive(drive.header.id),
      ),
    );
  }, [remotes, drive]);
  const remoteUrl = useMemo(() => {
    if (!isDefined(drive)) return null;

    try {
      const remote = remotes.find((remote) =>
        remote.meta.collectionId.equals(
          DriveCollectionId.forDrive(drive.header.id),
        ),
      );

      const channelUrl = (remote?.channel as GqlRequestChannel | undefined)
        ?.config.url;
      if (typeof channelUrl === "string") {
        return channelUrl;
      }

      return null;
    } catch (error) {
      console.error("Error determining remote URL:", error);
      return null;
    }
  }, [remotes, drive]);
  const renown = useRenown();
  const user = useUser();

  return useMemo(() => {
    if (!isRemoteDrive || !document?.header.id || !remoteUrl) {
      return null;
    }

    return async () => {
      // Get bearer token if user is authenticated: it names the switchboard
      // the link opens (F3g), unless that one answered as pre-F3g.
      const aud = bearerTargetOf(remoteUrl)?.aud;
      const token = user?.address
        ? await renown?.getBearerToken({
            expiresIn: 600,
            ...(aud === undefined ? {} : { aud }),
          })
        : undefined;

      // Build and return the switchboard URL with the document subgraph query
      return buildDocumentSubgraphUrl(
        remoteUrl,
        document.header.documentType,
        document.header.id,
        documentModelModule,
        token,
      );
    };
  }, [isRemoteDrive, remoteUrl, document, documentModelModule, user, renown]);
}
