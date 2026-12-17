import { useDocumentsByIds } from "@powerhousedao/reactor-browser";
import type {
  DocumentDriveDocument,
  Node,
} from "@powerhousedao/shared/document-drive";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReleasesState } from "../../document-models/releases/index.js";
import { VetraExplorer } from "./Explorer.js";
import {
  ImagesPage,
  InstallersPage,
  NOT_CONNECTED,
  NOTHING_RELEASED,
  PackagesPage,
  VersionsPage,
} from "./ReleasesPages.js";

vi.mock("@powerhousedao/design-system/connect", () => ({
  CreateDocumentWithTypeModal: () => null,
}));

vi.mock("@powerhousedao/reactor-browser", () => ({
  addDocument: vi.fn(),
  dispatchActions: vi.fn(),
  preloadEditorModule: vi.fn(),
  useDocumentModelModules: vi.fn(),
  useDocumentOperations: vi.fn(),
  useDocumentsByIds: vi.fn(() => []),
  useRenownAuth: vi.fn(() => ({ address: undefined })),
  useEditorModules: vi.fn(() => []),
  useSelectedNode: vi.fn(),
  useSetSelectedNode: vi.fn(),
  useUserPermissions: vi.fn(() => ({ isAllowedToCreateDocuments: true })),
}));

const LABS = "https://labs.example";
const folder = {
  kind: "folder",
  id: "b",
  name: "build",
  parentFolder: null,
} as Node;
const releasesFile = (parentFolder = "b"): Node =>
  ({
    kind: "file",
    id: "rel",
    name: "releases",
    documentType: "vetra-labs/releases",
    parentFolder,
  }) as Node;
const withDoc = [folder, releasesFile()];

const image = (tag: string, digest: string, pushedAt: string) => ({
  repository: "registry.example/cli",
  tag,
  digest,
  sizeBytes: 1024,
  pushedAt,
});
const installer = (os: string, name: string) => ({
  name,
  os,
  arch: "x64",
  kind: "exe",
  sizeBytes: 2 * 1024 * 1024,
  sha256: "sha256:0123456789abcdef0123456789abcdef",
  uploadedAt: "2026-12-10T10:00:00.000Z",
  updater: false,
});

const state: ReleasesState = {
  package: "launchframe-env-test",
  versions: [
    {
      version: "1.0.4",
      publishedAt: "2026-12-12T10:00:00.000Z",
      commit: "abcdef1234567890",
      removedAt: null,
      images: [
        image(
          "1.0.4",
          "sha256:aaaaaaaaaaaaaaaaaaaa",
          "2026-12-12T10:05:00.000Z",
        ),
      ],
      installers: [
        installer("windows", "setup.exe"),
        installer("macos", "app.dmg"),
      ],
    },
    {
      version: "1.0.3",
      publishedAt: "2026-12-10T10:00:00.000Z",
      commit: null,
      removedAt: "2026-12-11T10:00:00.000Z",
      images: [
        image(
          "cli:1.0.3",
          "sha256:old000000000000",
          "2026-12-10T10:01:00.000Z",
        ),
        image(
          "cli:1.0.3",
          "sha256:new111111111111",
          "2026-12-10T12:00:00.000Z",
        ),
      ],
      installers: [],
    },
    {
      version: "1.0.2",
      publishedAt: "2026-12-01T10:00:00.000Z",
      commit: null,
      removedAt: null,
      images: [],
      installers: [],
    },
  ],
} as unknown as ReleasesState;

function serve(global: ReleasesState | undefined) {
  vi.mocked(useDocumentsByIds).mockReturnValue(
    global ? ([{ header: { id: "rel" }, state: { global } }] as never) : [],
  );
}

const pages = [
  ["Versions", VersionsPage],
  ["Packages", PackagesPage],
  ["Images", ImagesPage],
  ["Installers", InstallersPage],
] as const;

describe("the releases pages", () => {
  beforeEach(() => serve(state));

  describe.each(pages)("%s", (_, Page) => {
    it("says Labs is not connected when there is no releases document", () => {
      serve(undefined);
      render(<Page nodes={[folder]} labsUrl={LABS} />);
      expect(screen.getByText(NOT_CONNECTED)).toBeInTheDocument();
      expect(NOT_CONNECTED).toBe("Not connected to Vetra Labs yet");
      expect(
        screen.getByRole("link", { name: /Open in Vetra Labs/ }),
      ).toHaveAttribute("href", LABS);
    });

    it("ignores a releases document outside the build folder", () => {
      serve(state);
      render(<Page nodes={[folder, releasesFile("elsewhere")]} />);
      expect(screen.getByText(NOT_CONNECTED)).toBeInTheDocument();
    });

    it("says nothing is released for a document without versions", () => {
      serve({ package: null, versions: [] });
      render(<Page nodes={withDoc} labsUrl={LABS} />);
      expect(screen.getByText("Nothing released yet")).toBeInTheDocument();
      expect(NOTHING_RELEASED).toBe("Nothing released yet");
      expect(
        screen.getByRole("link", { name: /Open in Vetra Labs/ }),
      ).toHaveAttribute("href", LABS);
    });
  });

  it("Versions lists the newest first with commit, image and systems", () => {
    render(<VersionsPage nodes={withDoc} labsUrl={LABS} />);
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows).toHaveLength(3);
    // The version, and the image tagged with it.
    expect(within(rows[0]).getAllByText("1.0.4")).toHaveLength(2);
    expect(within(rows[0]).getByText("abcdef1")).toBeInTheDocument();
    expect(within(rows[0]).getByText("Windows, macOS")).toBeInTheDocument();
    expect(within(rows[1]).getByText("1.0.3")).toBeInTheDocument();
    expect(within(rows[1]).getByText("cli:1.0.3")).toBeInTheDocument();
    expect(within(rows[2]).getAllByText("—").length).toBeGreaterThanOrEqual(2);
    expect(
      screen.getByRole("link", { name: /Open in Vetra Labs/ }),
    ).toHaveAttribute("href", LABS);
  });

  it("Packages gives an install command to a live version only", () => {
    render(<PackagesPage nodes={withDoc} />);
    expect(
      screen.getByText("ph install launchframe-env-test@1.0.4"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("ph install launchframe-env-test@1.0.2"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/@1\.0\.3/)).toBeNull();
    expect(screen.getByText("removed")).toBeInTheDocument();
  });

  it("Packages gives no install command when the package is unknown", () => {
    serve({ ...state, package: null });
    render(<PackagesPage nodes={withDoc} />);
    expect(screen.queryByText(/ph install/)).toBeNull();
    const row = screen.getByText("1.0.4").closest("tr") as HTMLElement;
    expect(within(row).getByText("—")).toBeInTheDocument();
  });

  it("Images shows the newest image of a tag and how often it was pushed", () => {
    render(<ImagesPage nodes={withDoc} />);
    expect(screen.getByText("pushed 2 times")).toBeInTheDocument();
    expect(screen.getByText(/new111111111/)).toBeInTheDocument();
    expect(screen.queryByText(/old000000000/)).toBeNull();
    expect(screen.queryByText(/pushed 1 times/)).toBeNull();
  });

  it("Installers lists each file with system, processor, kind, size, sha", () => {
    render(<InstallersPage nodes={withDoc} />);
    const row = screen.getByText("setup.exe").closest("tr") as HTMLElement;
    expect(within(row).getByText("Windows")).toBeInTheDocument();
    expect(within(row).getByText("x64")).toBeInTheDocument();
    expect(within(row).getByText("exe")).toBeInTheDocument();
    expect(within(row).getByText("2.0 MB")).toBeInTheDocument();
    expect(within(row).getByText("0123456789ab")).toBeInTheDocument();
    expect(screen.getByText("app.dmg")).toBeInTheDocument();
  });

  it("the Explorer's Versions page is VersionsPage, not the placeholder", () => {
    const drive = {
      header: { id: "d" },
      state: { global: { name: "Vetra", nodes: withDoc } },
    } as unknown as DocumentDriveDocument;
    render(<VetraExplorer document={drive} />);
    fireEvent.click(screen.getByRole("button", { name: "Versions" }));
    expect(screen.getByRole("columnheader", { name: "Commit" })).toBeVisible();
    expect(screen.queryByText(/Placeholder in the first version/)).toBeNull();
  });
});
