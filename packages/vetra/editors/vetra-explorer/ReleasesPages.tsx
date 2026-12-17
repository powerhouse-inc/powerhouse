import { useDocumentsByIds } from "@powerhousedao/reactor-browser";
import type { FileNode, Node } from "@powerhousedao/shared/document-drive";
import { Suspense, useMemo, type ReactNode } from "react";
import {
  RELEASES_DOCUMENT_TYPE,
  type ReleaseImage,
  type ReleaseInstaller,
  type ReleasesState,
  type ReleaseVersion,
} from "../../document-models/releases/index.js";
import { findLayoutFolder } from "../../drive-layout/index.js";

export const NOT_CONNECTED = "Not connected to Vetra Labs yet";
export const NOTHING_RELEASED = "Nothing released yet";
const NONE = "—";

type ReleasesDocument = {
  header: { id: string };
  state: { global: ReleasesState };
};

export type ReleasesPageProps = {
  nodes: readonly Node[];
  /** Where "Open in Vetra Labs" leads; without it the link is left out. */
  labsUrl?: string;
};

const OS_NAMES: Record<string, string> = {
  windows: "Windows",
  win32: "Windows",
  macos: "macOS",
  darwin: "macOS",
  linux: "Linux",
};
const osName = (os: string) => OS_NAMES[os.toLowerCase()] ?? os;

const shortCommit = (commit: string | null | undefined) =>
  commit?.slice(0, 7) ?? NONE;
const shortHash = (hash: string) => hash.replace(/^sha256:/, "").slice(0, 12);
const byNewest =
  <T,>(at: (item: T) => string) =>
  (a: T, b: T) =>
    at(b).localeCompare(at(a));

function formatSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined) return NONE;
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}

const formatTime = (iso: string) => iso.slice(0, 16).replace("T", " ");

/** The releases document of the drive's build folder; undefined while none exists. */
function useReleases(nodes: readonly Node[]): {
  found: boolean;
  state: ReleasesState | undefined;
} {
  const file = useMemo(() => {
    const folder = findLayoutFolder(nodes, "build");
    return nodes
      .filter((node): node is FileNode => node.kind === "file")
      .find(
        (node) =>
          node.documentType === RELEASES_DOCUMENT_TYPE &&
          folder !== undefined &&
          node.parentFolder === folder.id,
      );
  }, [nodes]);
  const ids = useMemo(() => (file ? [file.id] : []), [file]);
  const documents = useDocumentsByIds(ids) as unknown as ReleasesDocument[];
  const document = file
    ? documents.find((d) => d.header.id === file.id)
    : undefined;
  return { found: file !== undefined, state: document?.state.global };
}

const thClass = "px-4 py-2 font-medium";
const tdClass = "px-4 py-2";

function Table({ heads, children }: { heads: string[]; children: ReactNode }) {
  return (
    <table className="w-full rounded-md border border-border text-left text-sm">
      <thead className="text-muted-foreground">
        <tr>
          {heads.map((head) => (
            <th key={head} className={thClass}>
              {head}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-border">{children}</tbody>
    </table>
  );
}

function Frame({
  page,
  title,
  labsUrl,
  children,
}: {
  page: string;
  title: string;
  labsUrl?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      data-stage-page={page}
      className="mx-auto w-full max-w-5xl space-y-4 px-10 py-8"
    >
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">{title}</h1>
        {labsUrl ? (
          <a
            href={labsUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-9 items-center rounded-md border border-border bg-card px-3 text-sm font-medium text-foreground hover:bg-accent"
          >
            Open in Vetra Labs ↗
          </a>
        ) : null}
      </div>
      <Suspense fallback={null}>{children}</Suspense>
    </section>
  );
}

function Empty({ children }: { children: string }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

/** Shared by the four pages: the message for a missing or empty document, else the body. */
function Releases({
  nodes,
  render,
}: {
  nodes: readonly Node[];
  render: (state: ReleasesState) => ReactNode;
}) {
  const { found, state } = useReleases(nodes);
  if (!found || !state) return <Empty>{NOT_CONNECTED}</Empty>;
  if (state.versions.length === 0) return <Empty>{NOTHING_RELEASED}</Empty>;
  return <>{render(state)}</>;
}

const newestFirst = (versions: readonly ReleaseVersion[]) =>
  [...versions].sort(byNewest((v) => v.publishedAt));

function newestImage(
  images: readonly ReleaseImage[],
): ReleaseImage | undefined {
  return [...images].sort(byNewest((i) => i.pushedAt))[0];
}

function systemsOf(installers: readonly ReleaseInstaller[]) {
  return [...new Set(installers.map((i) => osName(i.os)))].join(", ");
}

export function VersionsPage({ nodes, labsUrl }: ReleasesPageProps) {
  return (
    <Frame page="versions" title="Build · Versions" labsUrl={labsUrl}>
      <Releases
        nodes={nodes}
        render={(state) => (
          <Table heads={["Version", "Published", "Commit", "Image", "Systems"]}>
            {newestFirst(state.versions).map((v) => {
              const image = newestImage(v.images);
              return (
                <tr key={v.version}>
                  <td className={`${tdClass} font-medium`}>{v.version}</td>
                  <td className={tdClass}>{formatTime(v.publishedAt)}</td>
                  <td className={`${tdClass} font-mono`}>
                    {shortCommit(v.commit)}
                  </td>
                  <td className={tdClass} data-image>
                    {image?.tag ?? NONE}
                  </td>
                  <td className={tdClass}>{systemsOf(v.installers) || NONE}</td>
                </tr>
              );
            })}
          </Table>
        )}
      />
    </Frame>
  );
}

export function PackagesPage({ nodes, labsUrl }: ReleasesPageProps) {
  return (
    <Frame page="packages" title="Build · Packages" labsUrl={labsUrl}>
      <Releases
        nodes={nodes}
        render={(state) => (
          <Table heads={["Version", "Published", "Install"]}>
            {newestFirst(state.versions).map((v) => (
              <tr key={v.version}>
                <td className={`${tdClass} font-medium`}>{v.version}</td>
                <td className={tdClass}>{formatTime(v.publishedAt)}</td>
                <td className={tdClass}>
                  {v.removedAt ? (
                    <span className="text-muted-foreground">removed</span>
                  ) : state.package ? (
                    <code className="font-mono">
                      {`ph install ${state.package}@${v.version}`}
                    </code>
                  ) : (
                    NONE
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
      />
    </Frame>
  );
}

export function ImagesPage({ nodes, labsUrl }: ReleasesPageProps) {
  return (
    <Frame page="images" title="Build · Images" labsUrl={labsUrl}>
      <Releases
        nodes={nodes}
        render={(state) => {
          const byTag = new Map<string, ReleaseImage[]>();
          for (const image of state.versions.flatMap((v) => v.images))
            byTag.set(image.tag, [...(byTag.get(image.tag) ?? []), image]);
          if (byTag.size === 0) return <Empty>{NONE}</Empty>;
          return (
            <Table heads={["Tag", "Repository", "Digest", "Size", "Pushed"]}>
              {[...byTag.values()]
                .map((images) => ({
                  latest: [...images].sort(byNewest((i) => i.pushedAt))[0],
                  count: images.length,
                }))
                .sort(byNewest((e) => e.latest.pushedAt))
                .map(({ latest, count }) => (
                  <tr key={latest.tag}>
                    <td className={`${tdClass} font-medium`}>{latest.tag}</td>
                    <td className={tdClass}>{latest.repository}</td>
                    <td className={`${tdClass} font-mono`}>
                      {shortHash(latest.digest)}
                    </td>
                    <td className={tdClass}>{formatSize(latest.sizeBytes)}</td>
                    <td className={tdClass}>
                      {formatTime(latest.pushedAt)}
                      {count > 1 ? (
                        <span className="ml-2 text-muted-foreground">
                          {`pushed ${count} times`}
                        </span>
                      ) : null}
                    </td>
                  </tr>
                ))}
            </Table>
          );
        }}
      />
    </Frame>
  );
}

export function InstallersPage({ nodes, labsUrl }: ReleasesPageProps) {
  return (
    <Frame page="installers" title="Build · Installers" labsUrl={labsUrl}>
      <Releases
        nodes={nodes}
        render={(state) => {
          const rows = newestFirst(state.versions).flatMap((v) =>
            v.installers.map((installer) => ({
              version: v.version,
              installer,
            })),
          );
          if (rows.length === 0) return <Empty>{NONE}</Empty>;
          return (
            <Table
              heads={[
                "File",
                "Version",
                "System",
                "Processor",
                "Kind",
                "Size",
                "SHA-256",
              ]}
            >
              {rows.map(({ version, installer: i }) => (
                <tr key={`${version}/${i.name}`}>
                  <td className={`${tdClass} font-medium`}>{i.name}</td>
                  <td className={tdClass}>{version}</td>
                  <td className={tdClass}>{osName(i.os)}</td>
                  <td className={tdClass}>{i.arch}</td>
                  <td className={tdClass}>{i.kind}</td>
                  <td className={tdClass}>{formatSize(i.sizeBytes)}</td>
                  <td className={`${tdClass} font-mono`}>
                    {shortHash(i.sha256)}
                  </td>
                </tr>
              ))}
            </Table>
          );
        }}
      />
    </Frame>
  );
}
