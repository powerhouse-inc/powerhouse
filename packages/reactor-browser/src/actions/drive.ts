import {
  REACTOR_DRIVE_DOCUMENT_TYPE,
  setSharingTypeAction,
} from "@powerhousedao/reactor-drive";
import { getPHStore } from "../hooks/ph-store.js";
import {
  DocumentChangeType,
  DriveCollectionId,
  isDriveAuthError,
  PropagationMode,
  type IReactorReadClient,
  type PollBehavior,
} from "@powerhousedao/reactor";
import {
  driveDocumentType,
  setAvailableOffline,
  setDriveIcon as createSetDriveIconAction,
  setDriveName as createSetDriveNameAction,
  setSharingType,
  type DocumentDriveDocument,
  type DriveInput,
  type SharingType,
} from "@powerhousedao/shared/document-drive";
import type {
  PHBaseState,
  PHDocument,
} from "@powerhousedao/shared/document-model";
import {
  DEFAULT_SIGNATURE_POLICY,
  requestedSignaturePolicy,
  type NewDocumentHeaderOptions,
} from "@powerhousedao/shared/document-model";
import { GraphQLOperationNotSupportedError } from "../graphql-client/errors.js";
import { fetchDriveInfo } from "./drive-info.js";
import { getUserPermissions } from "../utils/user.js";
import { showPHModal } from "../hooks/modals.js";
import { getFullReactorClient } from "../hooks/reactor.js";

const DEFAULT_INITIAL_SYNC_TIMEOUT_MS = 30_000;

// In-flight remote registrations keyed by collectionId. sync.list()/sync.add()
// is not atomic, so concurrent addRemoteDrive calls for the same drive would
// both miss the existing remote and register duplicates. Concurrent callers
// share the first registration instead.
const inFlightRemoteRegistrations = new Map<string, Promise<unknown>>();

export type AddRemoteDriveOptions = {
  pollBehavior?: PollBehavior;
  /**
   * When true, wait for the drive document to be materialized locally
   * (i.e. queryable via the reactor) before resolving. Without this,
   * `addRemoteDrive` returns as soon as the remote is registered with
   * the sync manager, before initial backfill delivers the drive.
   */
  awaitInitialSync?: boolean;
  /** Timeout for the initial-sync wait. Defaults to 30s. */
  initialSyncTimeoutMs?: number;
  signal?: AbortSignal;
};

/**
 * Resolves once a document with the given id is queryable through the
 * reactor client. Subscribes to Created events filtered by id and
 * short-circuits if the document already exists.
 */
export async function waitForDocumentReady(
  reactorClient: IReactorReadClient,
  documentId: string,
  options?: { timeoutMs?: number; signal?: AbortSignal },
): Promise<void> {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_INITIAL_SYNC_TIMEOUT_MS;
  const signal = options?.signal;

  return new Promise<void>((resolve, reject) => {
    let settled = false;
    // eslint-disable-next-line prefer-const
    let unsubscribe: (() => void) | undefined;
    // eslint-disable-next-line prefer-const
    let timer: ReturnType<typeof setTimeout> | undefined;
    let abortHandler: (() => void) | undefined;

    const settle = (action: () => void) => {
      if (settled) return;
      settled = true;
      unsubscribe?.();
      if (timer) clearTimeout(timer);
      if (abortHandler && signal) {
        signal.removeEventListener("abort", abortHandler);
      }
      action();
    };

    unsubscribe = reactorClient.subscribe({ ids: [documentId] }, (event) => {
      if (event.type === DocumentChangeType.Created) {
        settle(() => resolve());
      }
    });

    reactorClient
      .find({ ids: [documentId] })
      .then((existing) => {
        if (existing.results.length > 0) {
          settle(() => resolve());
        }
      })
      .catch(() => {
        // Ignore: the subscription will still resolve if the document arrives.
      });

    if (signal) {
      if (signal.aborted) {
        settle(() => reject(new DOMException("Aborted", "AbortError")));
        return;
      }
      abortHandler = () => {
        settle(() => reject(new DOMException("Aborted", "AbortError")));
      };
      signal.addEventListener("abort", abortHandler);
    }

    timer = setTimeout(() => {
      settle(() =>
        reject(
          new Error(
            `Timed out after ${timeoutMs}ms waiting for document ${documentId}`,
          ),
        ),
      );
    }, timeoutMs);
  });
}

export async function addDrive(input: DriveInput, preferredEditor?: string) {
  const { isAllowedToCreateDocuments } = getUserPermissions();
  if (!isAllowedToCreateDocuments) {
    throw new Error("User is not allowed to create drives");
  }

  const reactorClient = getPHStore()?.reactorClient;
  if (!reactorClient) {
    throw new Error("ReactorClient not initialized");
  }

  // A configured id (e.g. a local default drive) overrides the generated one,
  // and only a legacy drive can take a chosen id. Empty strings are the "not
  // provided" signal used by the Add Drive modal.
  const options: NewDocumentHeaderOptions = {
    initialState: {
      global: {
        name: input.global.name || "",
        icon: input.global.icon ?? null,
        nodes: [],
      },
    } as Partial<PHBaseState>,
    signaturePolicy: input.id
      ? requestedSignaturePolicy(input, "legacy")
      : input.signaturePolicy,
    id: input.id || undefined,
    protocolVersions: input.protocolVersions,
  };
  let driveDoc: DocumentDriveDocument;
  try {
    driveDoc = await reactorClient.newDocument<DocumentDriveDocument>(
      driveDocumentType,
      options,
    );
  } catch (error) {
    // A full client's host must name the policy; a bare light client against
    // a Switchboard without createDefaults takes the library's default.
    if (
      getFullReactorClient() ||
      !GraphQLOperationNotSupportedError.isError(error)
    ) {
      throw error;
    }
    driveDoc = await reactorClient.newDocument<DocumentDriveDocument>(
      driveDocumentType,
      { ...options, signaturePolicy: DEFAULT_SIGNATURE_POLICY },
    );
  }

  if (preferredEditor) {
    driveDoc.header.meta = { preferredEditor };
  }
  // The document's name too, as a rename sets it: what reads header.name sees the drive's.
  if (input.global.name) driveDoc.header.name = input.global.name;

  const handle = await reactorClient.write.create(driveDoc);
  return await handle.document<DocumentDriveDocument>();
}

export async function addRemoteDrive(
  url: string,
  driveId?: string,
  options?: AddRemoteDriveOptions,
) {
  // remote drives are a full reactor client feature (sync manager + find)
  const reactorClient = getFullReactorClient();
  if (!reactorClient) {
    throw new Error("ReactorClient not initialized");
  }

  const sync =
    getPHStore()?.reactorClientModule?.reactorModule?.syncModule?.syncManager;
  if (!sync) {
    throw new Error("Sync not initialized");
  }

  // Fetch drive info from the REST endpoint to get both id and graphqlEndpoint.
  // Sends the Renown token when there is one: a switchboard running
  // DOCUMENT_PERMISSIONS refuses a protected drive to an anonymous caller even
  // when the logged-in user holds a grant on it.
  //
  // Guarded by the same auth handler as the registration below: discovery is
  // the FIRST call that can be refused, so a rejection here has to prompt the
  // login too. Before this, it threw a bare Error outside the try and the
  // refusal surfaced as "drive not reachable".
  let driveInfo;
  try {
    driveInfo = await fetchDriveInfo(url);
  } catch (error) {
    if (isDriveAuthError(error)) {
      showPHModal({ type: "driveAuthRequired" });
    }
    throw error;
  }

  const resolvedDriveId = driveId ?? driveInfo.id;
  const collectionId = DriveCollectionId.forDrive(resolvedDriveId);

  const inFlight = inFlightRemoteRegistrations.get(collectionId.key);
  try {
    if (inFlight) {
      await inFlight;
    } else {
      const existingRemote = sync
        .list()
        .find((remote) => remote.meta.collectionId.equals(collectionId));

      if (!existingRemote) {
        const remoteName = crypto.randomUUID();
        const registration = sync
          .add(
            remoteName,
            collectionId,
            {
              type: "gql",
              parameters: {
                url: driveInfo.graphqlEndpoint,
              },
            },
            undefined,
            {
              // A drive removed here before comes back from the server.
              forgetRemovedDrive: true,
              ...(options?.pollBehavior && {
                pollBehavior: options.pollBehavior,
              }),
            },
          )
          .finally(() => inFlightRemoteRegistrations.delete(collectionId.key));
        inFlightRemoteRegistrations.set(collectionId.key, registration);
        await registration;
      }
    }
  } catch (error) {
    // Any drive add that fails because the caller isn't authorized (the
    // switchboard rejected it — Forbidden/Unauthorized) prompts a login,
    // regardless of which flow triggered the add. Re-throw so callers still
    // see the failure.
    if (isDriveAuthError(error)) {
      showPHModal({ type: "driveAuthRequired" });
    }
    throw error;
  }

  if (options?.awaitInitialSync) {
    await waitForDocumentReady(reactorClient.read, resolvedDriveId, {
      timeoutMs: options.initialSyncTimeoutMs,
      signal: options.signal,
    });
  }

  return resolvedDriveId;
}

export async function deleteDrive(driveId: string) {
  const { isAllowedToCreateDocuments } = getUserPermissions();
  if (!isAllowedToCreateDocuments) {
    throw new Error("User is not allowed to delete drives");
  }

  const reactorClient = getPHStore()?.reactorClient;
  if (!reactorClient) {
    throw new Error("ReactorClient not initialized");
  }

  const sync =
    getPHStore()?.reactorClientModule?.reactorModule?.syncModule?.syncManager;
  if (sync) {
    const collectionId = DriveCollectionId.forDrive(driveId);
    const remotes = sync
      .list()
      .filter((remote) => remote.meta.collectionId.equals(collectionId));
    for (const remote of remotes) {
      await sync.remove(remote.meta.name);
    }
  }

  const handle = await reactorClient.write.deleteDocument(
    driveId,
    PropagationMode.Cascade,
  );
  await handle.readable;
}

export async function renameDrive(
  driveId: string,
  name: string,
): Promise<PHDocument | undefined> {
  const { isAllowedToCreateDocuments } = getUserPermissions();
  if (!isAllowedToCreateDocuments) {
    throw new Error("User is not allowed to rename drives");
  }

  // drive renaming is only available on the full reactor client
  const reactorClient = getFullReactorClient();
  if (!reactorClient) {
    throw new Error("ReactorClient not initialized");
  }
  const handle = await reactorClient.write.rename(driveId, name);
  return await handle.document();
}

export async function setDriveAvailableOffline(
  driveId: string,
  availableOffline: boolean,
): Promise<PHDocument | undefined> {
  const { isAllowedToCreateDocuments } = getUserPermissions();
  if (!isAllowedToCreateDocuments) {
    throw new Error("User is not allowed to change drive availability");
  }

  const reactorClient = getPHStore()?.reactorClient;
  if (!reactorClient) {
    throw new Error("ReactorClient not initialized");
  }
  const handle = await reactorClient.write.execute(driveId, "main", [
    setAvailableOffline({ availableOffline }),
  ]);
  return await handle.document();
}

export async function setDriveSharingType(
  driveId: string,
  sharingType: SharingType,
): Promise<PHDocument | undefined> {
  const { isAllowedToCreateDocuments } = getUserPermissions();
  if (!isAllowedToCreateDocuments) {
    throw new Error("User is not allowed to change drive sharing type");
  }

  const reactorClient = getPHStore()?.reactorClient;
  if (!reactorClient) {
    throw new Error("ReactorClient not initialized");
  }
  const drive = await reactorClient.read.get(driveId);
  const handle = await reactorClient.write.execute(driveId, "main", [
    drive.header.documentType === REACTOR_DRIVE_DOCUMENT_TYPE
      ? setSharingTypeAction({ sharingType })
      : setSharingType({ type: sharingType }),
  ]);
  return await handle.document();
}

export async function setDriveMetadata(
  driveId: string,
  metadata: { name?: string | null; icon?: string | null },
): Promise<PHDocument | undefined> {
  const { isAllowedToCreateDocuments } = getUserPermissions();
  if (!isAllowedToCreateDocuments) {
    throw new Error("User is not allowed to update drive metadata");
  }

  const reactorClient = getPHStore()?.reactorClient;
  if (!reactorClient) {
    throw new Error("ReactorClient not initialized");
  }

  const actions: Array<
    | ReturnType<typeof createSetDriveNameAction>
    | ReturnType<typeof createSetDriveIconAction>
  > = [];
  // name is non-nullable in the drive model, so only a non-empty string is
  // forwarded; icon is nullable, so !== undefined is the "update requested"
  // signal and null is forwarded as the clear-the-icon request (#2659).
  if (metadata.name) {
    actions.push(createSetDriveNameAction({ name: metadata.name }));
  }
  if (metadata.icon !== undefined) {
    actions.push(createSetDriveIconAction({ icon: metadata.icon }));
  }
  if (actions.length === 0) {
    return undefined;
  }

  const handle = await reactorClient.write.execute(driveId, "main", actions);
  return await handle.document();
}
