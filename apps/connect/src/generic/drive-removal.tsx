import { useDrivePlacement } from "@powerhousedao/connect/hooks";
import { toast } from "@powerhousedao/connect/services";
import { ConnectConfirmationModal } from "@powerhousedao/design-system/connect";
import {
  deleteDrive,
  DriveCollectionId,
  getDriveName,
  useSync,
  useSyncList,
  useUserPermissions,
} from "@powerhousedao/reactor-browser";
import type { DocumentDriveDocument } from "@powerhousedao/shared/document-drive";
import { useState } from "react";

/** Synced with a server, kept only in this browser, or opened on a server. */
export type DriveKind = "synced" | "local" | "server";

/** How this Connect holds the drive, and its sync remote when it has one. */
export function useDriveKind(driveId: string) {
  const sync = useSync();
  const remote = useSyncList().find((r) =>
    r.meta.collectionId.equals(DriveCollectionId.forDrive(driveId)),
  );
  const placement = useDrivePlacement(driveId);
  const kind: DriveKind = remote
    ? "synced"
    : !sync || placement
      ? "server"
      : "local";
  return { kind, remote };
}

const REMOVE_TEXT: Record<Exclude<DriveKind, "server">, string> = {
  synced:
    "The drive and its documents are removed from this browser. The server keeps them, and you can add the drive again. Changes that are not sent yet are lost.",
  local:
    "This drive is only in this browser. It and its documents are deleted for good.",
};

/** Removing a drive: whether it is offered, asking first, and doing it. */
export function useDriveRemoval(
  drive: DocumentDriveDocument,
  onRemoved?: () => void | Promise<void>,
) {
  const driveId = drive.header.id;
  const name = getDriveName(drive);
  const { kind } = useDriveKind(driveId);
  const { isAllowedToCreateDocuments } = useUserPermissions();
  const [isConfirming, setIsConfirming] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);

  async function remove() {
    setIsConfirming(false);
    setIsRemoving(true);
    try {
      await deleteDrive(driveId);
      await onRemoved?.();
      toast(`"${name}" removed`, { type: "connect-deleted" });
    } catch (error) {
      console.error(`[Connect] Could not remove drive ${driveId}:`, error);
      toast(`Couldn\x27t remove "${name}". Please try again.`, {
        type: "error",
      });
      setIsRemoving(false);
    }
  }

  return {
    // Without a copy here, removing would delete the drive for everyone.
    canRemove: kind !== "server" && isAllowedToCreateDocuments,
    isRemoving,
    ask: () => setIsConfirming(true),
    dialog: kind !== "server" && (
      <ConnectConfirmationModal
        open={isConfirming}
        onOpenChange={setIsConfirming}
        header={`Remove "${name}"?`}
        body={REMOVE_TEXT[kind]}
        cancelLabel="Cancel"
        continueLabel={kind === "local" ? "Delete for good" : "Remove"}
        onCancel={() => setIsConfirming(false)}
        onContinue={() => void remove()}
      />
    ),
  };
}
