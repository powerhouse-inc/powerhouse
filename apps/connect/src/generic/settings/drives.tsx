import { useDrivePlacement } from "@powerhousedao/connect/hooks";
import { useForgetSettingsOpenedFrom } from "@powerhousedao/connect-core/router";
import { toast } from "@powerhousedao/connect/services";
import { Icon } from "@powerhousedao/design-system";
import { ConnectConfirmationModal } from "@powerhousedao/design-system/connect";
import type { ConnectionStateSnapshot } from "@powerhousedao/reactor";
import {
  deleteDrive,
  DriveCollectionId,
  getDriveName,
  useConnectionStates,
  useDrives,
  useDriveSystemInfo,
  useSync,
  useSyncList,
  useUserPermissions,
} from "@powerhousedao/reactor-browser";
import type { DocumentDriveDocument } from "@powerhousedao/shared/document-drive";
import { useId, useState } from "react";

/** Synced with a server, kept only in this browser, or opened on a server. */
type DriveKind = "synced" | "local" | "server";

type Status = { label: string; tone: string };

function syncStatus(connection: ConnectionStateSnapshot | undefined): Status {
  if (!connection) return { label: "Connecting", tone: "bg-muted-foreground" };
  if (connection.requiresAuth)
    return { label: "Sign in to sync", tone: "bg-warning" };
  if (connection.state === "error" || connection.pushBlocked)
    return { label: "Needs attention", tone: "bg-destructive" };
  if (connection.state === "connected")
    return connection.receivingPages
      ? { label: "Syncing", tone: "bg-warning" }
      : { label: "Connected", tone: "bg-success" };
  if (connection.state === "disconnected")
    return { label: "Offline", tone: "bg-muted-foreground" };
  return { label: "Connecting", tone: "bg-muted-foreground" };
}

const REMOVE_TEXT: Record<Exclude<DriveKind, "server">, string> = {
  synced:
    "The drive and its documents are removed from this browser. The server keeps them. Changes that are not sent yet are lost. To add the drive here again, you first have to clear this browser's data in Storage.",
  local:
    "This drive is only in this browser. It and its documents are deleted for good.",
};

function DriveRow({ drive }: { drive: DocumentDriveDocument }) {
  const driveId = drive.header.id;
  const name = getDriveName(drive);
  const sync = useSync();
  const remote = useSyncList().find((r) =>
    r.meta.collectionId.equals(DriveCollectionId.forDrive(driveId)),
  );
  const connections = useConnectionStates();
  const placement = useDrivePlacement(driveId);
  const info = useDriveSystemInfo(drive);
  const { isAllowedToCreateDocuments } = useUserPermissions();
  const forgetOpenedFrom = useForgetSettingsOpenedFrom();
  const [isOpen, setIsOpen] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const detailsId = useId();

  // Without a copy here, removing would delete the drive for everyone.
  const kind: DriveKind = remote
    ? "synced"
    : !sync || placement
      ? "server"
      : "local";
  const status: Status =
    kind === "synced"
      ? syncStatus(connections.get(remote!.meta.name))
      : kind === "server"
        ? { label: "Opened on the server", tone: "bg-success" }
        : { label: "Only in this browser", tone: "bg-muted-foreground" };

  async function remove() {
    setIsConfirming(false);
    setIsRemoving(true);
    try {
      await deleteDrive(driveId);
      // Settings may have been opened from the removed drive.
      await forgetOpenedFrom();
      toast(`"${name}" removed`, { type: "connect-deleted" });
    } catch (error) {
      console.error(`[Connect] Could not remove drive ${driveId}:`, error);
      toast(`Couldn\x27t remove "${name}". Please try again.`, {
        type: "error",
      });
      setIsRemoving(false);
    }
  }

  return (
    <li className="border-b border-border text-sm/5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={detailsId}
          onClick={() => setIsOpen((open) => !open)}
          className="flex min-w-0 flex-1 basis-60 items-center gap-2 text-left"
        >
          <Icon
            name="ChevronDown"
            size={14}
            className={`shrink-0 text-muted-foreground transition-transform ${isOpen ? "" : "-rotate-90"}`}
          />
          {drive.state.global.icon ? (
            <img
              alt=""
              className="size-5 shrink-0 rounded-sm object-contain"
              src={drive.state.global.icon}
            />
          ) : (
            <Icon
              name={kind === "local" ? "Hdd" : "Server"}
              size={18}
              className="shrink-0"
            />
          )}
          <span className="truncate font-semibold text-foreground">{name}</span>
        </button>
        <div className="flex w-full items-center gap-3 pl-6 sm:w-auto sm:pl-0">
          <span className="flex items-center gap-2 text-muted-foreground sm:w-44">
            <span
              aria-hidden
              className={`size-2 shrink-0 rounded-full ${status.tone}`}
            />
            {status.label}
          </span>
          <div className="ml-auto flex justify-end sm:w-24">
            {kind !== "server" && isAllowedToCreateDocuments && (
              <button
                type="button"
                aria-label={`Remove ${name}`}
                disabled={isRemoving}
                onClick={() => setIsConfirming(true)}
                className="rounded-md border border-border px-3 py-1 text-xs font-medium text-destructive transition-colors hover:hover-effect disabled:disabled-effect"
              >
                {isRemoving ? "Removing…" : "Remove"}
              </button>
            )}
          </div>
        </div>
      </div>
      {isOpen && (
        <dl
          id={detailsId}
          className="grid max-w-3xl grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 pb-4 pl-6"
        >
          {info.status === "ready" && (
            <>
              <dt className="text-muted-foreground">Server</dt>
              <dd className="wrap-anywhere">{info.host}</dd>
              <dt className="text-muted-foreground">Server version</dt>
              <dd>{info.version}</dd>
            </>
          )}
          <dt className="text-muted-foreground">Drive ID</dt>
          <dd className="font-mono text-xs/5 wrap-anywhere">{driveId}</dd>
        </dl>
      )}
      {kind !== "server" && (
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
      )}
    </li>
  );
}

/** Every drive with its sync state, and a way to remove it. */
export const Drives: React.FC = () => {
  const drives = useDrives() ?? [];
  return (
    <section>
      <h2 className="hidden text-lg font-semibold text-foreground md:block">
        Drives
      </h2>
      <p className="mt-1 mb-5 text-sm text-muted-foreground">
        The drives in this Connect and how they sync.
      </p>
      {drives.length === 0 ? (
        <p className="text-sm text-foreground">No drives yet.</p>
      ) : (
        <ul className="border-t border-border">
          {drives.map((drive) => (
            <DriveRow key={drive.header.id} drive={drive} />
          ))}
        </ul>
      )}
    </section>
  );
};
