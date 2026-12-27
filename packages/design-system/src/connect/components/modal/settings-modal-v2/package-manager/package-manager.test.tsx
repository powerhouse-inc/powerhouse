import type { RegistryPackage } from "@powerhousedao/shared/registry";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { PackageManager } from "./package-manager.js";

const pkg = (over: Partial<RegistryPackage>) =>
  ({
    name: "@x/one",
    version: "1.0.0",
    status: "registry-install",
    // Pinned, as an environment installs it.
    spec: `${over.name ?? "@x/one"}@1.0.0`,
    manifest: { name: "@x/one", description: "First package" },
    ...over,
  }) as RegistryPackage;

function mount(
  installed: RegistryPackage[],
  available: RegistryPackage[] = [],
  onInstall = vi.fn((_spec: string) => Promise.resolve()),
) {
  const onUninstall = vi.fn();
  render(
    <PackageManager
      mutable
      installedPackages={installed}
      availablePackages={available}
      initialTab={available.length > 0 ? "available" : "installed"}
      onInstall={onInstall}
      onUninstall={onUninstall}
    />,
  );
  return { onInstall, onUninstall };
}

it("installs an available package from a visible button", async () => {
  const { onInstall } = mount([], [pkg({ status: "available" })]);
  fireEvent.click(screen.getByRole("button", { name: "Install: @x/one" }));
  await waitFor(() => expect(onInstall).toHaveBeenCalledWith("@x/one"));
});

it("shows Update only when there is one", async () => {
  const { onInstall } = mount([
    pkg({ latestVersion: "1.1.0" }),
    pkg({ name: "@x/two", latestVersion: "1.0.0" }),
  ]);
  expect(screen.queryByRole("button", { name: /Update.*@x\/two/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /Update all/ })).toBeNull();
  fireEvent.click(
    screen.getByRole("button", { name: "Update to 1.1.0: @x/one" }),
  );
  await waitFor(() => expect(onInstall).toHaveBeenCalledWith("@x/one@1.1.0"));
});

it("updates all, past one that fails", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const onInstall = vi.fn((spec: string) =>
    spec.startsWith("@x/one")
      ? Promise.reject(new Error("no"))
      : Promise.resolve(),
  );
  mount(
    [
      pkg({ latestVersion: "1.1.0" }),
      pkg({ name: "@x/two", latestVersion: "2.0.0" }),
    ],
    [],
    onInstall,
  );
  fireEvent.click(screen.getByRole("button", { name: "Update all (2)" }));
  await waitFor(() =>
    expect(onInstall.mock.calls.map(([spec]) => spec)).toEqual([
      "@x/one@1.1.0",
      "@x/two@2.0.0",
    ]),
  );
});

it("opens the reason of a mismatch, and has no action for a built-in package", () => {
  const reason = "zod: requires ^3, Connect provides 4.6.5";
  mount([pkg({ status: "local-install", sharedDepWarnings: [reason] })]);
  expect(screen.queryByText(reason)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "@x/one: 1 mismatch" }));
  expect(screen.getByText(reason)).toBeTruthy();
  expect(
    screen.queryByRole("button", { name: /Install|Update|More actions/ }),
  ).toBeNull();
});
