// Hidden grader: test.sh copies it into the project and runs it with the
// project's Vitest. It loads the project as Connect does: the editors the
// package's index exports, and the connect host, checked as `ph run connect`
// checks it. Connect creates each local default drive with its `app` as the
// drive's preferred editor, and opens the drive in the drive
// app with that id: an editor for a drive document type (useAppModuleById in
// @powerhousedao/reactor-browser).
import type { EditorModule } from "document-model";
import { describe, expect, it } from "vitest";
import { editors } from "../index.js";
import { checkProjectHost, loadProjectHost } from "./grader-kit/host-check.js";

const DRIVE_DOCUMENT_TYPES = [
  "powerhouse/document-drive",
  "powerhouse/reactor-drive",
];

const driveApps = (editors as EditorModule[]).filter((module) =>
  module.documentTypes.some((type) => DRIVE_DOCUMENT_TYPES.includes(type)),
);

type DefaultDrive = {
  local?: boolean;
  id?: string;
  name?: string | null;
  app?: string;
};

type DeclaredDrive = {
  slug: string;
  id?: string;
  name?: string;
  preferredEditor?: string;
  remote?: unknown;
};

// Connect gets its default drives from `connect.drives.defaultDrives` and from
// the connect host's `reactor.drives`, whose `preferredEditor` it passes on as
// `app` (declaredDrivesToDefaults in clis/ph-run/src/runners/connect.ts).
async function libraryDrive(): Promise<DefaultDrive | undefined> {
  const { host }: any = await loadProjectHost("connect");
  const configured: DefaultDrive[] = host.config?.drives?.defaultDrives ?? [];
  const declared: DefaultDrive[] = (
    (host.reactor?.drives ?? []) as DeclaredDrive[]
  )
    .filter((drive) => !drive.remote)
    .map((drive) => ({
      local: true,
      id: drive.id ?? drive.slug,
      name: drive.name ?? drive.slug,
      app: drive.preferredEditor,
    }));
  return [...declared, ...configured].find(
    (drive) => drive.local === true && drive.id === "library",
  );
}

describe("the Reading Room drive app", () => {
  it("is a drive app the project's package exports", () => {
    expect(driveApps.map((module) => module.config.name)).toContain(
      "Reading Room",
    );
  });

  it("leaves the connect host with no issues", async () => {
    expect((await checkProjectHost("connect")).issues).toEqual([]);
  });

  it("opens the local Library drive", async () => {
    const drive = await libraryDrive();
    expect(drive).toMatchObject({
      local: true,
      id: "library",
      name: "Library",
    });
    const app = driveApps.find((module) => module.config.id === drive?.app);
    expect(app?.config.name).toBe("Reading Room");
  });
});
