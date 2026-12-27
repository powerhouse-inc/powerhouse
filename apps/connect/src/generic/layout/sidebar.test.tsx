// @vitest-environment happy-dom

import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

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
  ConnectSidebar: () => null,
  ConnectTooltipProvider: (props: { children?: React.ReactNode }) =>
    props.children,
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
  useRenownProfile: () => undefined,
  useLinkProps: () => ({ href: "/d/team-chat", onClick: vi.fn() }),
  useSelectedDriveSafe: () => [undefined],
  useUser: () => undefined,
}));
vi.mock("@powerhousedao/connect-core/router", () => ({
  useNavRoutes: () => [],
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

describe("Connect's sidebar drives", () => {
  it("marks a drive with the badge its app gives it", async () => {
    const { SidebarDriveItems } = await import("./sidebar.js");
    render(<SidebarDriveItems />);
    expect(JSON.parse(screen.getByTestId("item").dataset.badge!)).toEqual({
      unread: true,
    });
  });
});
