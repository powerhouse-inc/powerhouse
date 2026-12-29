// @vitest-environment happy-dom

import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The app a drive opens in, as useAppModuleById finds it; none by default.
const apps = vi.hoisted(() => ({ module: undefined as unknown }));

// The tiles themselves are the design system's (tested there): here, what
// Connect's home passes them.
vi.mock(
  "@powerhousedao/connect/utils",
  () => import("../../utils/drive-badge-total.js"),
);
vi.mock("@powerhousedao/design-system/connect", () => ({
  DriveAuthGate: () => null,
  HomeScreen: (props: { children?: React.ReactNode; tileSize?: string }) => (
    <div data-testid="grid" data-size={props.tileSize ?? ""}>
      {props.children}
    </div>
  ),
  HomeScreenAddDriveItem: (props: { size?: string }) => (
    <div data-testid="add" data-size={props.size ?? ""} />
  ),
  HomeScreenItem: (props: {
    title: string;
    description?: string;
    size?: string;
    badge?: unknown;
  }) => (
    <div
      data-testid="tile"
      data-size={props.size ?? ""}
      data-badge={JSON.stringify(props.badge ?? null)}
    >
      {props.title}
      {props.description ? <p>{props.description}</p> : null}
    </div>
  ),
}));
// Only the home tiles store from the app's hooks: the barrel's other hooks
// bring Sentry and the registry.
vi.mock(
  "@powerhousedao/connect/hooks",
  () => import("../../hooks/home-tiles-preferences.js"),
);
vi.mock("../editors/app-container.js", () => ({ AppContainer: () => null }));
vi.mock("../editors/document-editor-container.js", () => ({
  DocumentEditorContainer: () => null,
}));
vi.mock("@powerhousedao/connect/components/shared", () => ({
  DriveIcon: () => null,
}));
vi.mock("@powerhousedao/connect/config", () => ({
  connectConfig: { routerBasename: "/home-tiles-test" },
}));
vi.mock("@powerhousedao/connect-core/runtime-config", () => ({
  getRuntimeConfig: () => ({ connect: {} }),
}));
vi.mock("@powerhousedao/connect-core/router", () => ({
  useDriveRouteData: () => ({}),
}));
vi.mock("./use-drive-auth-gate.js", () => ({
  useDriveAuthGate: () => ({ gate: null, dismiss: vi.fn() }),
  useVisibleDrives: () => [],
}));
vi.mock("../hooks/use-renown-login.js", () => ({
  useOpenRenownLogin: () => vi.fn(),
}));
vi.mock("@powerhousedao/reactor-browser", () => ({
  getDriveName: (drive: { header: { name: string } }) => drive.header.name,
  logout: vi.fn(),
  makeDriveSlug: () => "finance",
  preloadDrive: vi.fn(),
  setSelectedDrive: vi.fn(),
  useAppModuleById: () => apps.module,
  useIsAddDriveEnabled: () => true,
  useLinkProps: () => ({ href: "/d/finance", onClick: vi.fn() }),
}));

const drive = {
  header: { id: "d1", name: "Finance", meta: {} },
  state: { global: { name: "Finance" } },
} as never;

const load = () => import("./content.js");

beforeEach(async () => {
  apps.module = undefined;
  const { setHomeTilesPreferences, DEFAULT_HOME_TILES } =
    await import("@powerhousedao/connect/hooks");
  setHomeTilesPreferences(DEFAULT_HOME_TILES);
});

const choose = async (change: Record<string, unknown>) => {
  const { setHomeTilesPreferences } =
    await import("@powerhousedao/connect/hooks");
  setHomeTilesPreferences(change);
};

describe("Connect's home tiles", () => {
  it("shows a drive's app under its name by default", async () => {
    const { HomeDriveItem } = await load();
    render(<HomeDriveItem drive={drive} />);
    expect(screen.getByText("Drive Explorer App")).toBeTruthy();
  });

  it("leaves the app out when someone turns it off", async () => {
    await choose({ showDriveApp: false });
    const { HomeDriveItem } = await load();
    render(<HomeDriveItem drive={drive} />);
    expect(screen.getByText("Finance")).toBeTruthy();
    expect(screen.queryByText("Drive Explorer App")).toBeNull();
  });

  it("shows the badge the drive's app gives it", async () => {
    apps.module = {
      Component: () => null,
      documentTypes: ["powerhouse/document-drive"],
      config: { id: "chat", name: "Chat" },
      useDriveBadge: () => ({ count: 2, label: "2 mentions" }),
    };
    const { HomeDriveItem } = await load();
    render(<HomeDriveItem drive={drive} />);
    expect(JSON.parse(screen.getByTestId("tile").dataset.badge!)).toEqual({
      count: 2,
      label: "2 mentions",
    });
  });

  it("gives the tiles, the add-drive tile and the grid the chosen size", async () => {
    await choose({ iconSize: "large" });
    const { ConnectHomeScreen, HomeAddDriveItem, HomeDriveItem } = await load();
    render(
      <ConnectHomeScreen>
        <HomeDriveItem drive={drive} />
        <HomeAddDriveItem />
      </ConnectHomeScreen>,
    );
    expect(screen.getByTestId("grid").dataset.size).toBe("large");
    expect(screen.getByTestId("tile").dataset.size).toBe("large");
    expect(screen.getByTestId("add").dataset.size).toBe("large");
  });
});
