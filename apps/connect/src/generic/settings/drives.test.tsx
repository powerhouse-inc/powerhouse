// @vitest-environment happy-dom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Drives } from "./drives.js";

const state = vi.hoisted(() => ({
  remotes: [] as unknown[],
  placement: undefined as unknown,
  allowed: true,
  deleteDrive: vi.fn(() => Promise.resolve()),
}));
const drive = {
  header: { id: "d1", name: "Atlas", meta: {} },
  state: { global: { name: "Atlas", icon: null } },
};

vi.mock("@powerhousedao/reactor-browser", () => ({
  deleteDrive: state.deleteDrive,
  DriveCollectionId: { forDrive: (id: string) => id },
  getDriveName: () => "Atlas",
  useConnectionStates: () =>
    new Map([["r1", { state: "connected", receivingPages: false }]]),
  useDrives: () => [drive],
  useDriveSystemInfo: () => ({ status: "local" }),
  useSync: () => ({}),
  useSyncList: () => state.remotes,
  useUserPermissions: () => ({ isAllowedToCreateDocuments: state.allowed }),
}));
vi.mock("@powerhousedao/connect/hooks", () => ({
  useDrivePlacement: () => state.placement,
}));
vi.mock("@powerhousedao/connect/services", () => ({ toast: vi.fn() }));
vi.mock("@powerhousedao/connect-core/router", () => ({
  useForgetSettingsOpenedFrom: () => () => Promise.resolve(),
}));

const synced = [
  {
    meta: { name: "r1", collectionId: { equals: (id: string) => id === "d1" } },
  },
];

beforeEach(() => {
  state.remotes = [];
  state.placement = undefined;
  state.allowed = true;
  state.deleteDrive.mockClear();
});
afterEach(cleanup);

const removeButton = () => screen.getByRole("button", { name: "Remove Atlas" });

it("asks before it removes a drive, and does nothing on cancel", async () => {
  state.remotes = synced;
  render(<Drives />);
  expect(screen.getByText("Connected")).toBeTruthy();
  fireEvent.click(removeButton());
  expect(await screen.findByText(/removed from this browser/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(state.deleteDrive).not.toHaveBeenCalled();

  fireEvent.click(removeButton());
  fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
  await waitFor(() => expect(state.deleteDrive).toHaveBeenCalledWith("d1"));
});

it("says that a drive without a server is gone for good", async () => {
  render(<Drives />);
  expect(screen.getByText("Only in this browser")).toBeTruthy();
  fireEvent.click(removeButton());
  expect(await screen.findByText(/deleted for good/)).toBeTruthy();
});

it("does not offer to remove a drive that is open on the server", () => {
  state.placement = { mode: "remote" };
  render(<Drives />);
  expect(screen.getByText("Opened on the server")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Remove Atlas" })).toBeNull();
});

it("does not offer it without the permission", () => {
  state.allowed = false;
  render(<Drives />);
  expect(screen.queryByRole("button", { name: "Remove Atlas" })).toBeNull();
});
