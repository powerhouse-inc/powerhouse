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

const packageFile: Node = {
  kind: "file",
  id: "pkg",
  name: "launchframe-env-test",
  documentType: "powerhouse/package",
  parentFolder: null,
} as Node;
const withPackage = [...withDoc, packageFile];

// Labs' shape: the repository inside the app's Harbor project, and the bare tag.
const image = (
  tag: string,
  digest: string,
  pushedAt: string,
  repository = "cli",
) => ({
  repository,
  tag,
  digest,
  sizeBytes: 1024,
  pushedAt,
});
const installer = (
  os: string,
  name: string,
  kind = os === "windows" ? "nsis" : "dmg",
  updater = false,
) => ({
  name,
  os,
  arch: "x64",
  kind,
  sizeBytes: 2 * 1024 * 1024,
  sha256: "sha256:0123456789abcdef0123456789abcdef",
  uploadedAt: "2026-12-10T10:00:00.000Z",
  updater,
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
        installer("windows", "setup.exe", "nsis", true),
        installer("macos", "app.dmg"),
      ],
    },
    {
      version: "1.0.3",
      publishedAt: "2026-12-10T10:00:00.000Z",
      commit: null,
      removedAt: "2026-12-11T10:00:00.000Z",
      images: [
        image("1.0.3", "sha256:old000000000000", "2026-12-10T10:01:00.000Z"),
        image("1.0.3", "sha256:new111111111111", "2026-12-10T12:00:00.000Z"),
        // The same tag in another repository of the project: another image.
        image(
          "1.0.3",
          "sha256:web222222222222",
          "2026-12-10T11:00:00.000Z",
          "web",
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

const packageDoc = (githubUrl: string | null) => ({
  header: { id: "pkg" },
  state: { global: { name: "launchframe-env-test", githubUrl } },
});

/** Serves the releases document, and the package document when given. */
function serve(
  global: ReleasesState | undefined,
  pkg?: ReturnType<typeof packageDoc>,
) {
  const documents = [
    ...(global ? [{ header: { id: "rel" }, state: { global } }] : []),
    ...(pkg ? [pkg] : []),
  ];
  vi.mocked(useDocumentsByIds).mockImplementation(
    (ids) =>
      documents.filter((d) => ids?.includes(d.header.id) ?? false) as never,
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

  /** A cell's light: lit when the version shipped that artifact. */
  const light = (row: HTMLElement, name: string) =>
    within(row).getByRole("img", { name });

  it("Versions lists the newest first and lights what each version shipped", () => {
    render(<VersionsPage nodes={withDoc} labsUrl={LABS} />);
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getByText("1.0.4")).toBeInTheDocument();
    expect(within(rows[0]).getByText("abcdef1")).toBeInTheDocument();
    expect(within(rows[0]).getByText("cli:1.0.4")).toBeInTheDocument();
    expect(light(rows[0], "Package: published")).toHaveAttribute(
      "data-lit",
      "true",
    );
    expect(light(rows[0], "Image: cli:1.0.4")).toHaveAttribute(
      "data-lit",
      "true",
    );
    expect(light(rows[0], "Windows: 1 installer")).toHaveAttribute(
      "data-lit",
      "true",
    );
    expect(light(rows[0], "macOS: 1 installer")).toHaveAttribute(
      "data-lit",
      "true",
    );
    expect(light(rows[0], "Linux: none")).toHaveAttribute("data-lit", "false");
    // One entry per repository, newest push first.
    expect(
      within(rows[1]).getByText("cli:1.0.3, web:1.0.3"),
    ).toBeInTheDocument();
    expect(light(rows[2], "Image: none")).toHaveAttribute("data-lit", "false");
    expect(light(rows[2], "macOS: none")).toHaveAttribute("data-lit", "false");
    expect(
      screen.getByRole("link", { name: /Open in Vetra Labs/ }),
    ).toHaveAttribute("href", LABS);
  });

  it("Versions marks the newest live version Latest and a removed one Removed", () => {
    render(<VersionsPage nodes={withDoc} />);
    const rows = screen.getAllByRole("row").slice(1);
    expect(within(rows[0]).getByText("Latest")).toBeInTheDocument();
    expect(within(rows[1]).getByText("Removed")).toBeInTheDocument();
    expect(light(rows[1], "Package: removed")).toHaveAttribute(
      "data-lit",
      "false",
    );
    expect(within(rows[0]).queryByText("Removed")).toBeNull();
    expect(within(rows[2]).queryByText("Removed")).toBeNull();
    expect(screen.getAllByText("Latest")).toHaveLength(1);
  });

  it("Versions gives Latest to the newest version still published", () => {
    const [newest, ...rest] = state.versions;
    serve({
      ...state,
      versions: [{ ...newest, removedAt: "2026-12-13T10:00:00.000Z" }, ...rest],
    });
    render(<VersionsPage nodes={withDoc} />);
    const rows = screen.getAllByRole("row").slice(1);
    expect(within(rows[0]).queryByText("Latest")).toBeNull();
    expect(within(rows[1]).queryByText("Latest")).toBeNull();
    expect(within(rows[2]).getByText("Latest")).toBeInTheDocument();
  });

  it("Versions shows when each version was published, in UTC", () => {
    render(<VersionsPage nodes={withDoc} />);
    expect(screen.getByText("12 Dec 2026, 10:00 UTC")).toBeInTheDocument();
  });

  it("Versions links the commit when the package names its GitHub repository", () => {
    serve(state, packageDoc("https://github.com/acme/launchframe.git"));
    render(<VersionsPage nodes={withPackage} />);
    expect(screen.getByRole("link", { name: "abcdef1" })).toHaveAttribute(
      "href",
      "https://github.com/acme/launchframe/commit/abcdef1234567890",
    );
  });

  it.each([
    ["no repository", null],
    ["a repository outside GitHub", "https://gitlab.com/acme/launchframe"],
    ["a GitHub URL that is no repository", "https://github.com/acme"],
  ])("Versions shows a plain commit for %s", (_, githubUrl) => {
    serve(state, packageDoc(githubUrl));
    render(<VersionsPage nodes={withPackage} />);
    expect(screen.getByText("abcdef1")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "abcdef1" })).toBeNull();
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
    expect(screen.getByText("Removed")).toBeInTheDocument();
    const latest = screen.getByText("1.0.4").closest("tr") as HTMLElement;
    expect(within(latest).getByText("Latest")).toBeInTheDocument();
  });

  it("Packages copies a version's install command", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    render(<PackagesPage nodes={withDoc} />);
    fireEvent.click(
      screen.getByRole("button", { name: "Copy the install command of 1.0.4" }),
    );
    expect(writeText).toHaveBeenCalledWith(
      "ph install launchframe-env-test@1.0.4",
    );
    expect(await screen.findByText("Copied")).toBeInTheDocument();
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

  it("Images keeps the same tag in two repositories apart", () => {
    render(<ImagesPage nodes={withDoc} />);
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows).toHaveLength(3);
    const cli = screen.getByText("cli:1.0.3").closest("tr") as HTMLElement;
    expect(within(cli).getByText("pushed 2 times")).toBeInTheDocument();
    const web = screen.getByText("web:1.0.3").closest("tr") as HTMLElement;
    expect(within(web).getByText(/web222222222/)).toBeInTheDocument();
    expect(within(web).queryByText(/pushed/)).toBeNull();
    expect(screen.getByText("cli:1.0.4")).toBeInTheDocument();
  });

  const imageRow = (name: string) =>
    screen.getByText(name).closest("tr") as HTMLElement;

  it("Images marks each repository's image of the latest version Latest", () => {
    render(<ImagesPage nodes={withDoc} />);
    expect(
      within(imageRow("cli:1.0.4")).getByText("Latest"),
    ).toBeInTheDocument();
    // web's only image is of 1.0.3, which was removed.
    expect(within(imageRow("web:1.0.3")).queryByText("Latest")).toBeNull();
    expect(within(imageRow("cli:1.0.3")).queryByText("Latest")).toBeNull();
  });

  it("Images keeps Latest on the latest version when an older one is pushed again", () => {
    const [newest, older, oldest] = state.versions;
    serve({
      ...state,
      versions: [
        newest,
        {
          ...older,
          removedAt: null,
          images: [
            image(
              "1.0.3",
              "sha256:rebuilt00000000",
              "2026-12-13T10:00:00.000Z",
            ),
          ],
        },
        oldest,
      ],
    });
    render(<ImagesPage nodes={withDoc} />);
    expect(
      within(imageRow("cli:1.0.4")).getByText("Latest"),
    ).toBeInTheDocument();
    expect(within(imageRow("cli:1.0.3")).queryByText("Latest")).toBeNull();
  });

  it("Installers groups the files by version and system, kinds in plain words", () => {
    render(<InstallersPage nodes={withDoc} />);
    const version = screen.getByRole("group", { name: /1\.0\.4/ });
    const windows = within(version).getByRole("region", { name: "Windows" });
    const file = within(windows)
      .getByText("setup.exe")
      .closest("li") as HTMLElement;
    expect(within(file).getByText("Windows installer")).toBeInTheDocument();
    expect(within(file).getByText("x64")).toBeInTheDocument();
    expect(within(file).getByText("2.0 MB")).toBeInTheDocument();
    expect(within(file).getByText("0123456789ab")).toBeInTheDocument();
    expect(within(file).getByText("Used for updates")).toBeInTheDocument();
    const macos = within(version).getByRole("region", { name: "macOS" });
    expect(within(macos).getByText("app.dmg")).toBeInTheDocument();
    expect(within(macos).getByText("Disk image")).toBeInTheDocument();
    expect(within(macos).queryByText("Used for updates")).toBeNull();
    // Versions without installers get no group.
    expect(screen.queryByRole("group", { name: /1\.0\.3/ })).toBeNull();
  });

  it("Installers opens the newest version and folds the older ones", () => {
    const [newest, removed, oldest] = state.versions;
    serve({
      ...state,
      versions: [
        newest,
        removed,
        {
          ...oldest,
          installers: [installer("linux", "app.AppImage", "appimage")],
        },
      ],
    });
    render(<InstallersPage nodes={withDoc} />);
    expect(screen.getByRole("group", { name: /1\.0\.4/ })).toHaveAttribute(
      "open",
    );
    const older = screen.getByRole("group", { name: /1\.0\.2/ });
    expect(older).not.toHaveAttribute("open");
    expect(within(older).getByText("AppImage")).toBeInTheDocument();
  });

  it("Installers opens the Latest version, not a newer removed one", () => {
    const [newest, removed, oldest] = state.versions;
    serve({
      ...state,
      versions: [
        { ...newest, removedAt: "2026-12-13T10:00:00.000Z" },
        removed,
        {
          ...oldest,
          installers: [installer("linux", "app.AppImage", "appimage")],
        },
      ],
    });
    render(<InstallersPage nodes={withDoc} />);
    expect(screen.getByRole("group", { name: /1\.0\.4/ })).not.toHaveAttribute(
      "open",
    );
    expect(screen.getByRole("group", { name: /1\.0\.2/ })).toHaveAttribute(
      "open",
    );
  });

  it("a copy the browser refuses says so", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    render(<InstallersPage nodes={withDoc} />);
    fireEvent.click(
      screen.getByRole("button", { name: "Copy the SHA-256 of setup.exe" }),
    );
    expect(await screen.findByText("Copy failed")).toBeInTheDocument();
  });

  it("offers no copy where the browser has no clipboard", () => {
    Object.defineProperty(navigator, "clipboard", {
      value: undefined,
      configurable: true,
    });
    render(<PackagesPage nodes={withDoc} />);
    expect(
      screen.getByText("ph install launchframe-env-test@1.0.4"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Copy/ })).toBeNull();
  });

  it("Installers copies a file's full SHA-256", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    render(<InstallersPage nodes={withDoc} />);
    fireEvent.click(
      screen.getByRole("button", { name: "Copy the SHA-256 of setup.exe" }),
    );
    expect(writeText).toHaveBeenCalledWith("0123456789abcdef0123456789abcdef");
    expect(await screen.findByText("Copied")).toBeInTheDocument();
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
