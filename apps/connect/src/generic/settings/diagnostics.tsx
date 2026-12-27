import { shortGitSha } from "@powerhousedao/connect/utils";
import {
  DriveCollectionId,
  getDriveName,
  showPHModal,
  useDrives,
  useDriveSystemInfo,
  useSyncList,
} from "@powerhousedao/reactor-browser";
import type { DocumentDriveDocument } from "@powerhousedao/shared/document-drive";

function ServerRow({ drive }: { drive: DocumentDriveDocument }) {
  const info = useDriveSystemInfo(drive);
  const cell = "py-2 pr-4 align-top";
  return (
    <tr className="border-t border-border">
      <td className={`${cell} font-medium text-foreground`}>
        {getDriveName(drive)}
      </td>
      {info.status === "ready" ? (
        <>
          <td className={`${cell} wrap-anywhere`}>{info.host}</td>
          <td className={cell}>{info.version}</td>
          <td className={`${cell} font-mono`}>
            {info.gitUrl ? (
              <a
                className="underline"
                href={info.gitUrl}
                target="_blank"
                rel="noreferrer noopener"
                title={info.gitHash}
              >
                {shortGitSha(info.gitHash)}
              </a>
            ) : (
              <span title={info.gitHash}>{shortGitSha(info.gitHash)}</span>
            )}
          </td>
        </>
      ) : (
        <td className={`${cell} text-muted-foreground`} colSpan={3}>
          {info.status === "error"
            ? "The server did not answer"
            : "Asking the server…"}
        </td>
      )}
    </tr>
  );
}

/** For finding out why something does not work: the inspector and the servers. */
export const Diagnostics: React.FC = () => {
  const drives = useDrives() ?? [];
  const remotes = useSyncList();
  const synced = drives.filter((drive) =>
    remotes.some((remote) =>
      remote.meta.collectionId.equals(
        DriveCollectionId.forDrive(drive.header.id),
      ),
    ),
  );
  return (
    <section>
      <h2 className="mb-5 hidden text-lg font-semibold text-foreground md:block">
        Diagnostics
      </h2>
      <div className="flex max-w-2xl flex-wrap items-center justify-between gap-4 rounded-lg border border-border p-4">
        <div className="min-w-0 flex-1 basis-64 text-sm">
          <h3 className="font-semibold text-foreground">Inspector</h3>
          <p className="mt-1 text-muted-foreground">
            Look into the local database and the state of the sync.
          </p>
        </div>
        <button
          type="button"
          onClick={() => showPHModal({ type: "inspector" })}
          className="rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground transition-colors hover:hover-effect"
        >
          Open Inspector
        </button>
      </div>
      <h3 className="mt-8 mb-2 text-sm font-semibold text-foreground">
        Connected servers
      </h3>
      {synced.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No drive is connected to a server.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-muted-foreground">
              <tr>
                {["Drive", "Server", "Version", "Build"].map((heading) => (
                  <th key={heading} className="py-2 pr-4 font-normal">
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {synced.map((drive) => (
                <ServerRow key={drive.header.id} drive={drive} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
