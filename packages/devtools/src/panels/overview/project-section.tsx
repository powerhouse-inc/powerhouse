import { TriangleAlert } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { DevStackInfo, ProjectPackageManifest } from "../../api.js";
import { Callout } from "../../components/callout.js";
import { CopyButton } from "../../components/copy-button.js";
import { DescriptionList } from "../../components/description-list.js";
import { Skeleton } from "../../components/loading.js";
import { RelTime } from "../../components/rel-time.js";
import { Section } from "../../components/section.js";
import { Mono, Muted, Prose, TextButton } from "../../components/text.js";
import { plural } from "../../lib/plural.js";
import { useProject } from "../../project/provider.js";

const MANIFEST_FILE = "powerhouse.manifest.json";

type ReadManifest = Extract<ProjectPackageManifest, { state: "read" }>;
type ManifestField = "name" | "description" | "category" | "publisher";

/** What Connect shows differently because of each manifest field. */
function manifestWarnings(
  manifest: ReadManifest,
  packageName: string | null,
): Partial<Record<ManifestField, string>> {
  return {
    ...(packageName !== null &&
      manifest.name !== packageName && {
        name:
          manifest.name === null
            ? `${MANIFEST_FILE} has no name. ph build refuses to build until it matches package.json.`
            : `${MANIFEST_FILE} names the package ${manifest.name}. ph build refuses to build until it matches package.json.`,
      }),
    ...(manifest.description === null && {
      description: "No description. Connect shows the package without one.",
    }),
    ...(manifest.category === null && {
      category: "No category. Connect shows the package without one.",
    }),
    ...(manifest.publisher.name === null && {
      publisher:
        "No publisher. Connect's drive app picker credits the apps to the package name instead.",
    }),
  };
}

function WarningMark({ label }: { label: string }) {
  return (
    <span
      data-testid="ph-info-warning"
      title={label}
      className="ml-1 inline-flex align-[-1px] text-warning"
    >
      <TriangleAlert aria-hidden className="size-3" />
      <span className="sr-only">{label}</span>
    </span>
  );
}

/** Only an http(s) address with a host becomes a link. */
function ExternalUrl({ url }: { url: string }) {
  if (!/^https?:\/\/[^\s/]/i.test(url)) return <Mono>{url}</Mono>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="font-mono text-[11.5px] text-primary underline-offset-2 hover:underline"
    >
      {url.replace(/^https?:\/\//i, "")}
    </a>
  );
}

const LONG_TEXT = 280;

/** Text past `LONG_TEXT` characters, cut until the reader asks for all of it. */
function LongText({ text }: { text: string }) {
  const [whole, setWhole] = useState(false);
  const chars = [...text];
  if (chars.length <= LONG_TEXT) return text;
  return (
    <>
      {whole ? text : `${chars.slice(0, LONG_TEXT).join("").trimEnd()}…`}{" "}
      <TextButton data-testid="ph-info-more" onClick={() => setWhole(!whole)}>
        {whole ? "Show less" : "Show all"}
      </TextButton>
    </>
  );
}

function ManifestCallout({ state }: { state: "missing" | "invalid" }) {
  return (
    <Callout
      tone="warn"
      data-testid="ph-project-manifest"
      data-state={state}
      title={
        state === "missing"
          ? `No ${MANIFEST_FILE}`
          : `${MANIFEST_FILE} is not a JSON object`
      }
      className="mb-3"
    >
      <Prose
        text={
          state === "missing"
            ? "Connect reads the package's description, category, publisher and modules from it. `ph init` writes it, and `ph generate` adds each module."
            : "Connect cannot read the package's description, category, publisher and modules from it. Repair the JSON."
        }
      />
    </Callout>
  );
}

function startedAt(info: DevStackInfo): number | null {
  const at = info.startedAt ? Date.parse(info.startedAt) : NaN;
  return Number.isNaN(at) ? null : at;
}

export function ProjectSection({ info }: { info: DevStackInfo | null }) {
  const view = useProject();
  const at = info && startedAt(info);
  const root =
    view.state === "ready" ? (
      <span className="-my-1 flex min-w-0 items-center gap-1">
        <Mono
          data-testid="ph-info-root"
          title={view.snapshot.root}
          className="min-w-0 truncate"
        >
          {view.snapshot.root}
        </Mono>
        <CopyButton text={view.snapshot.root} />
      </span>
    ) : view.state === "loading" ? (
      <Skeleton className="w-48 max-w-full" />
    ) : (
      <Muted>unknown</Muted>
    );
  const value = (bar: string, node: (info: DevStackInfo) => ReactNode) =>
    info ? node(info) : <Skeleton className={bar} />;
  const manifest = view.state === "ready" ? view.snapshot.manifest : undefined;
  const warnings =
    manifest?.state === "read"
      ? manifestWarnings(manifest, info?.project.name ?? null)
      : {};
  const warningCount = Object.keys(warnings).length;
  /** A manifest field: a bar while the project is read, a dash when unset. */
  const field = (
    name: ManifestField,
    bar: string,
    node: (manifest: ReadManifest) => ReactNode,
  ) => {
    if (view.state === "loading") return <Skeleton className={bar} />;
    if (view.state === "unavailable") return <Muted>unknown</Muted>;
    const shown = manifest?.state === "read" ? node(manifest) : null;
    return (
      <span data-testid={`ph-info-${name}`}>
        {shown ?? <Muted>—</Muted>}
        {warnings[name] && <WarningMark label={warnings[name]} />}
      </span>
    );
  };
  return (
    <Section
      title="Project"
      actions={
        warningCount > 0 && (
          <span className="text-warning">
            {plural(warningCount, "warning")}
          </span>
        )
      }
    >
      {manifest && manifest.state !== "read" && (
        <ManifestCallout state={manifest.state} />
      )}
      <DescriptionList
        rows={[
          [
            "Package",
            value("w-40", (i) => (
              <span data-testid="ph-info-project">
                {i.project.name ?? <Muted>unknown</Muted>}
                {warnings.name && <WarningMark label={warnings.name} />}
              </span>
            )),
          ],
          [
            "Version",
            value("w-12", (i) => (
              <Mono data-testid="ph-info-version">
                {i.project.version ?? <Muted>unknown</Muted>}
              </Mono>
            )),
          ],
          [
            "Description",
            field(
              "description",
              "w-56",
              (m) => m.description && <LongText text={m.description} />,
            ),
          ],
          ["Category", field("category", "w-20", (m) => m.category)],
          [
            "Publisher",
            field(
              "publisher",
              "w-40",
              ({ publisher: { name, url } }) =>
                (name ?? url) && (
                  <>
                    {name}
                    {name && url && <Muted> · </Muted>}
                    {url && <ExternalUrl url={url} />}
                  </>
                ),
            ),
          ],
          [
            "License",
            value("w-20", (i) => (
              <Mono data-testid="ph-info-license">
                {i.project.license ?? <Muted>—</Muted>}
              </Mono>
            )),
          ],
          [
            "ph CLI",
            value("w-24", (i) => (
              <Mono data-testid="ph-info-ph-version">
                {i.ph.version === "unknown" ? (
                  <Muted>unknown</Muted>
                ) : (
                  i.ph.version
                )}
              </Mono>
            )),
          ],
          [
            "Started",
            value("w-16", () =>
              at ? (
                <span>
                  {new Date(at).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                  <Muted>
                    {" · "}
                    <span data-testid="ph-info-started-at">
                      <RelTime at={at} />
                    </span>
                  </Muted>
                </span>
              ) : (
                <span data-testid="ph-info-started-at">
                  <Muted>unknown</Muted>
                </span>
              ),
            ),
          ],
          ["Root", root],
        ]}
      />
    </Section>
  );
}
