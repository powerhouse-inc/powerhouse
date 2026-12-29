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
import { CopyButton, Light, Pill } from "./lights.js";
import { findPackageNode } from "./tree.js";

export const NOT_CONNECTED = "Not connected to Vetra Labs yet";
export const NOTHING_RELEASED = "Nothing released yet";
const NONE = "—";

type ReleasesDocument = {
  header: { id: string };
  state: { global: ReleasesState };
};

type PackageDocument = {
  header: { id: string };
  state: { global: { githubUrl?: string | null } };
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
const bareHash = (hash: string) => hash.replace(/^sha256:/, "");
const shortHash = (hash: string) => bareHash(hash).slice(0, 12);
/** An image as the registry names it: `cli:1.0.4`. */
const imageName = (image: ReleaseImage) => `${image.repository}:${image.tag}`;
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

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** `2026-12-12T10:00:00.000Z` as `12 Dec 2026, 10:00 UTC`; Labs records UTC. */
export function formatTime(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso);
  if (!match) return iso;
  const [, year, month, day, hour, minute] = match;
  const name = MONTHS[Number(month) - 1] ?? month;
  return `${Number(day)} ${name} ${year}, ${hour}:${minute} UTC`;
}

/**
 * The repository's address on GitHub, `https://github.com/<owner>/<repo>`, or
 * undefined when the URL names no GitHub repository.
 */
function githubRepository(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return undefined;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:")
    return undefined;
  if (!["github.com", "www.github.com"].includes(parsed.hostname.toLowerCase()))
    return undefined;
  const parts = parsed.pathname.split("/").filter(Boolean);
  if (parts.length !== 2) return undefined;
  const [owner, repo] = [parts[0], parts[1].replace(/\.git$/, "")];
  if (!owner || !repo) return undefined;
  return `https://github.com/${owner}/${repo}`;
}

/** The GitHub repository the drive's package document names, if any. */
function usePackageRepository(nodes: readonly Node[]): string | undefined {
  const file = useMemo(() => findPackageNode(nodes), [nodes]);
  const ids = useMemo(() => (file ? [file.id] : []), [file]);
  const documents = useDocumentsByIds(ids) as unknown as PackageDocument[];
  const document = file
    ? documents.find((d) => d.header.id === file.id)
    : undefined;
  return githubRepository(document?.state.global.githubUrl);
}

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

const thClass = "px-4 py-2.5 font-medium";
const tdClass = "px-4 py-3";

function Table({ heads, children }: { heads: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-card">
      <table className="w-full text-left text-sm tabular-nums">
        <thead className="border-b border-border text-xs text-muted-foreground">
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
    </div>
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
      className="mx-auto w-full max-w-5xl space-y-6 px-10 py-8"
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

/** The newest version still published: the one `ph install` gets without a version. */
const latestOf = (versions: readonly ReleaseVersion[]) =>
  newestFirst(versions).find((v) => !v.removedAt)?.version;

/** Each image name (repository and tag) with its pushes, newest push first. */
function imagesByName(images: readonly ReleaseImage[]) {
  const byName = new Map<string, ReleaseImage[]>();
  for (const image of images) {
    const name = imageName(image);
    byName.set(name, [...(byName.get(name) ?? []), image]);
  }
  return [...byName.entries()]
    .map(([name, pushes]) => ({
      name,
      latest: [...pushes].sort(byNewest((i) => i.pushedAt))[0],
      count: pushes.length,
    }))
    .sort(byNewest((entry) => entry.latest.pushedAt));
}

/** The systems the board and the Installers page show first, in this order. */
const SYSTEMS = ["macOS", "Windows", "Linux"] as const;

/** Installers by system name, the board's systems first. */
function bySystem(installers: readonly ReleaseInstaller[]) {
  const groups = new Map<string, ReleaseInstaller[]>();
  for (const system of SYSTEMS) groups.set(system, []);
  for (const installer of installers) {
    const system = osName(installer.os);
    groups.set(system, [...(groups.get(system) ?? []), installer]);
  }
  return [...groups.entries()].filter(([, files]) => files.length > 0);
}

const countOf = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

function VersionName({
  version,
  latest,
}: {
  version: ReleaseVersion;
  latest: boolean;
}) {
  return (
    <span className="flex items-center gap-2">
      <span
        className={
          version.removedAt
            ? "text-muted-foreground line-through"
            : "font-semibold"
        }
      >
        {version.version}
      </span>
      {latest ? <Pill kind="latest">Latest</Pill> : null}
      {version.removedAt ? <Pill kind="removed">Removed</Pill> : null}
    </span>
  );
}

export function VersionsPage({ nodes, labsUrl }: ReleasesPageProps) {
  return (
    <Frame page="versions" title="Build · Versions" labsUrl={labsUrl}>
      <Releases
        nodes={nodes}
        render={(state) => <VersionsBoard nodes={nodes} state={state} />}
      />
    </Frame>
  );
}

const COMMIT = /^[0-9a-f]{7,40}$/i;

function Commit({
  commit,
  repository,
}: {
  commit: string | null | undefined;
  repository: string | undefined;
}) {
  if (!commit || !repository || !COMMIT.test(commit))
    return <>{shortCommit(commit)}</>;
  return (
    <a
      href={`${repository}/commit/${commit}`}
      target="_blank"
      rel="noreferrer"
      className="underline-offset-2 hover:underline"
    >
      {shortCommit(commit)}
    </a>
  );
}

/**
 * Every version as a row of lights: its package, its image and its
 * installers per system, lit when the version shipped them.
 */
function VersionsBoard({
  nodes,
  state,
}: {
  nodes: readonly Node[];
  state: ReleasesState;
}) {
  const repository = usePackageRepository(nodes);
  const latest = latestOf(state.versions);
  return (
    <Table
      heads={["Version", "Published", "Commit", "Package", "Image", ...SYSTEMS]}
    >
      {newestFirst(state.versions).map((v) => {
        const images = imagesByName(v.images).map((entry) => entry.name);
        const isLatest = v.version === latest;
        return (
          <tr
            key={v.version}
            className={isLatest ? "bg-vetra-primary/10" : undefined}
          >
            <td className={tdClass}>
              <VersionName version={v} latest={isLatest} />
            </td>
            <td
              className={`${tdClass} whitespace-nowrap text-muted-foreground`}
            >
              {formatTime(v.publishedAt)}
            </td>
            <td className={`${tdClass} font-mono text-xs`}>
              <Commit commit={v.commit} repository={repository} />
            </td>
            <td className={tdClass}>
              <Light
                tone={v.removedAt ? "off" : "lit"}
                label={`Package: ${v.removedAt ? "removed" : "published"}`}
              />
            </td>
            <td className={tdClass} data-image>
              <span className="flex items-center gap-2">
                <Light
                  tone={images.length > 0 ? "lit" : "off"}
                  label={`Image: ${images.join(", ") || "none"}`}
                />
                {images.length > 0 ? (
                  <span className="font-mono text-xs">{images.join(", ")}</span>
                ) : null}
              </span>
            </td>
            {SYSTEMS.map((system) => {
              const n = v.installers.filter(
                (i) => osName(i.os) === system,
              ).length;
              return (
                <td key={system} className={tdClass}>
                  <span className="flex items-center gap-2">
                    <Light
                      tone={n > 0 ? "lit" : "off"}
                      label={`${system}: ${n > 0 ? countOf(n, "installer") : "none"}`}
                    />
                    {n > 1 ? (
                      <span className="text-xs text-muted-foreground">{n}</span>
                    ) : null}
                  </span>
                </td>
              );
            })}
          </tr>
        );
      })}
    </Table>
  );
}

export function PackagesPage({ nodes, labsUrl }: ReleasesPageProps) {
  return (
    <Frame page="packages" title="Build · Packages" labsUrl={labsUrl}>
      <Releases
        nodes={nodes}
        render={(state) => {
          const latest = latestOf(state.versions);
          return (
            <Table heads={["Version", "Published", "Install"]}>
              {newestFirst(state.versions).map((v) => {
                const command = state.package
                  ? `ph install ${state.package}@${v.version}`
                  : undefined;
                return (
                  <tr key={v.version}>
                    <td className={tdClass}>
                      <VersionName version={v} latest={v.version === latest} />
                    </td>
                    <td
                      className={`${tdClass} whitespace-nowrap text-muted-foreground`}
                    >
                      {formatTime(v.publishedAt)}
                    </td>
                    <td className={tdClass}>
                      {v.removedAt ? null : command ? (
                        <span className="flex items-center gap-2">
                          <code className="rounded-sm bg-muted px-2 py-1 font-mono text-xs">
                            {command}
                          </code>
                          <CopyButton
                            text={command}
                            label={`Copy the install command of ${v.version}`}
                          />
                        </span>
                      ) : (
                        NONE
                      )}
                    </td>
                  </tr>
                );
              })}
            </Table>
          );
        }}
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
          const images = imagesByName(state.versions.flatMap((v) => v.images));
          if (images.length === 0) return <Empty>{NONE}</Empty>;
          // Each repository's image of the newest version still published:
          // what Latest means on every page, whatever was pushed last.
          const newest = new Set<string>();
          const seen = new Set<string>();
          for (const version of newestFirst(state.versions)) {
            if (version.removedAt) continue;
            for (const image of version.images) {
              if (seen.has(image.repository)) continue;
              seen.add(image.repository);
              newest.add(imageName(image));
            }
          }
          return (
            <Table heads={["Image", "Digest", "Size", "Pushed"]}>
              {images.map(({ name, latest, count }) => (
                <tr key={name}>
                  <td className={tdClass}>
                    <span className="flex items-center gap-2">
                      <Light
                        tone={newest.has(name) ? "lit" : "off"}
                        label={
                          newest.has(name)
                            ? `${name}: the image of the latest version`
                            : `${name}: an older image`
                        }
                      />
                      <span className="font-mono text-xs font-medium">
                        {name}
                      </span>
                      {newest.has(name) ? (
                        <Pill kind="latest">Latest</Pill>
                      ) : null}
                    </span>
                  </td>
                  <td
                    className={`${tdClass} font-mono text-xs text-muted-foreground`}
                  >
                    {shortHash(latest.digest)}
                  </td>
                  <td className={tdClass}>{formatSize(latest.sizeBytes)}</td>
                  <td className={`${tdClass} text-muted-foreground`}>
                    <span className="whitespace-nowrap">
                      {formatTime(latest.pushedAt)}
                    </span>
                    {count > 1 ? (
                      <span className="ml-2 text-xs">{`pushed ${count} times`}</span>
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

/** Installer kinds as people call them. */
const KIND_NAMES: Record<string, string> = {
  nsis: "Windows installer",
  msi: "Windows installer (MSI)",
  dmg: "Disk image",
  "app-tarball": "App archive",
  appimage: "AppImage",
  deb: "Debian package",
  rpm: "RPM package",
};
const kindName = (kind: string) => KIND_NAMES[kind.toLowerCase()] ?? kind;

function InstallerFile({ file }: { file: ReleaseInstaller }) {
  return (
    <li className="space-y-1.5 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{kindName(file.kind)}</span>
        <Pill kind="quiet">{file.arch}</Pill>
        {file.updater ? <Pill kind="latest">Used for updates</Pill> : null}
      </div>
      <div className="text-xs break-all text-muted-foreground">{file.name}</div>
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <span>{formatSize(file.sizeBytes)}</span>
        <span className="font-mono" title={bareHash(file.sha256)}>
          {shortHash(file.sha256)}
        </span>
        <CopyButton
          text={bareHash(file.sha256)}
          label={`Copy the SHA-256 of ${file.name}`}
        />
      </div>
    </li>
  );
}

export function InstallersPage({ nodes, labsUrl }: ReleasesPageProps) {
  return (
    <Frame page="installers" title="Build · Installers" labsUrl={labsUrl}>
      <Releases
        nodes={nodes}
        render={(state) => {
          const latest = latestOf(state.versions);
          const versions = newestFirst(state.versions).filter(
            (v) => v.installers.length > 0,
          );
          if (versions.length === 0) return <Empty>{NONE}</Empty>;
          // The newest version still published opens; a newer removed one stays folded.
          const opened =
            versions.find((v) => !v.removedAt)?.version ?? versions[0].version;
          return (
            <div className="space-y-3">
              {versions.map((v) => (
                <details
                  key={v.version}
                  open={v.version === opened}
                  aria-label={`Version ${v.version}`}
                  className="group rounded-lg border border-border bg-card"
                >
                  <summary className="flex cursor-pointer list-none items-center gap-4 px-4 py-3 text-sm focus-visible:outline-2 focus-visible:outline-ring">
                    <span
                      aria-hidden
                      className="text-muted-foreground transition-transform group-open:rotate-90"
                    >
                      ›
                    </span>
                    <VersionName version={v} latest={v.version === latest} />
                    <span className="text-muted-foreground">
                      {formatTime(v.publishedAt)}
                    </span>
                    <span className="ml-auto flex items-center gap-3 text-xs text-muted-foreground">
                      {SYSTEMS.map((system) => {
                        const n = v.installers.filter(
                          (i) => osName(i.os) === system,
                        ).length;
                        return (
                          <span
                            key={system}
                            className="flex items-center gap-1.5"
                          >
                            <Light
                              tone={n > 0 ? "lit" : "off"}
                              label={`${system}: ${n > 0 ? countOf(n, "installer") : "none"}`}
                            />
                            {system}
                          </span>
                        );
                      })}
                    </span>
                  </summary>
                  <div className="grid gap-x-8 border-t border-border px-4 md:grid-cols-3">
                    {bySystem(v.installers).map(([system, files]) => (
                      <section
                        key={system}
                        aria-label={system}
                        className="pt-3"
                      >
                        <h2 className="text-xs font-medium text-muted-foreground">
                          {system}
                        </h2>
                        <ul className="divide-y divide-border">
                          {files.map((file) => (
                            <InstallerFile key={file.name} file={file} />
                          ))}
                        </ul>
                      </section>
                    ))}
                  </div>
                </details>
              ))}
            </div>
          );
        }}
      />
    </Frame>
  );
}
