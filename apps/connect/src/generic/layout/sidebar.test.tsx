// @vitest-environment happy-dom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const account = vi.hoisted(() => ({
  user: undefined as { address: string; profile?: object } | undefined,
  loaded: undefined as object | undefined,
  matches: [] as { routeId: string }[],
}));

const drive = {
  header: { id: "d1", name: "Team chat", meta: { preferredEditor: "chat" } },
  state: { global: { name: "Team chat" } },
};

// The strip's items are the design system's (tested there): here, what
// Connect passes them.
vi.mock(
  "@powerhousedao/connect/utils",
  () => import("../../utils/drive-badge-total.js"),
);
vi.mock("@powerhousedao/design-system/connect", () => ({
  ConnectSidebar: (props: { profileUrl?: string; phone?: string }) => (
    <div
      data-testid="sidebar"
      data-profile-url={props.profileUrl}
      data-phone={props.phone}
    />
  ),
  ConnectTooltipProvider: (props: { children?: React.ReactNode }) =>
    props.children,
  useConnectBranding: () => ({}),
  SidebarAddDriveItem: () => null,
  SidebarItem: (props: { title: string; badge?: unknown }) => (
    <div data-testid="item" data-badge={JSON.stringify(props.badge ?? null)}>
      {props.title}
    </div>
  ),
}));
vi.mock("@powerhousedao/reactor-browser", () => ({
  getDriveName: (d: typeof drive) => d.header.name,
  isPlainClick: () => true,
  logout: vi.fn(),
  makeDriveSlug: () => "team-chat",
  preloadDrive: vi.fn(),
  setSelectedDrive: vi.fn(),
  showPHModal: vi.fn(),
  useAppModuleById: (id: string) =>
    id === "chat"
      ? {
          Component: () => null,
          documentTypes: ["powerhouse/document-drive"],
          config: { id: "chat", name: "Chat" },
          useDriveBadge: () => ({ unread: true }),
        }
      : undefined,
  useIsAddDriveEnabled: () => false,
  useRenown: () => ({ baseUrl: "https://renown.example/" }),
  useRenownProfile: () => account.loaded,
  useLinkProps: () => ({ href: "/d/team-chat", onClick: vi.fn() }),
  useSelectedDriveSafe: () => [undefined],
  useUser: () => account.user,
}));
vi.mock("@powerhousedao/connect-core/router", () => ({
  SETTINGS_ROUTE_ID: "/settings",
  useNavRoutes: () => [],
}));
vi.mock("@powerhousedao/connect-core/runtime-config", () => ({
  getRuntimeConfig: () => ({ connect: {} }),
}));
vi.mock("@tanstack/react-router", () => ({
  useRouter: () => ({ matchRoute: () => false }),
  useRouterState: (options: { select: (state: object) => unknown }) =>
    options.select({ matches: account.matches }),
}));
vi.mock("@powerhousedao/connect/components/shared", () => ({
  DriveIcon: () => null,
  ErrorBoundary: (props: { children?: React.ReactNode }) => props.children,
}));
vi.mock("../hooks/use-renown-login.js", () => ({
  useOpenRenownLogin: () => vi.fn(),
}));
vi.mock("../pages/use-drive-auth-gate.js", () => ({
  useVisibleDrives: () => [drive],
}));

afterEach(cleanup);

describe("Connect's sidebar drives", () => {
  it("marks a drive with the badge its app gives it", async () => {
    const { SidebarDriveItems } = await import("./sidebar.js");
    render(<SidebarDriveItems />);
    expect(JSON.parse(screen.getByTestId("item").dataset.badge!)).toEqual({
      unread: true,
    });
  });
});

describe("Connect's sidebar on a phone", () => {
  it("leaves the whole screen to settings, which have a row of their own", async () => {
    const { Sidebar } = await import("./sidebar.js");
    const { rerender } = render(<Sidebar />);
    expect(screen.getByTestId("sidebar").dataset.phone).toBe("top");
    account.matches = [{ routeId: "/settings" }];
    rerender(<Sidebar />);
    expect(screen.getByTestId("sidebar").dataset.phone).toBe("none");
    account.matches = [];
  });
});

describe("Connect's account menu", () => {
  const address = "0xaaa1";

  it.each([
    ["the profile stored at sign-in", { avatarUrl: "a" }, undefined],
    ["the profile Renown sends now", undefined, { name: "Ann" }],
  ])("links to Renown with %s", async (_, profile, loaded) => {
    Object.assign(account, { user: { address, profile }, loaded });
    const { Sidebar } = await import("./sidebar.js");
    render(<Sidebar />);
    expect(screen.getByTestId("sidebar").dataset.profileUrl).toBe(
      "https://renown.example/profile/0xaaa1",
    );
  });

  it("has no link for an address without a profile", async () => {
    Object.assign(account, { user: { address }, loaded: undefined });
    const { Sidebar } = await import("./sidebar.js");
    render(<Sidebar />);
    expect(screen.getByTestId("sidebar").dataset.profileUrl).toBe("");
  });
});
