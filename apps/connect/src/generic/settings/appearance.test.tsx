// @vitest-environment happy-dom

import { primeRuntimeConfig } from "@powerhousedao/connect-core/runtime-config";
import type { RuntimePowerhouseConfig } from "@powerhousedao/shared/connect";
import { DEFAULT_CONNECT_CONFIG } from "@powerhousedao/shared/connect";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Only the home tiles store from the app's hooks: the barrel's other hooks
// bring Sentry and the registry.
vi.mock(
  "@powerhousedao/connect/hooks",
  () => import("../../hooks/home-tiles-preferences.js"),
);
primeRuntimeConfig({
  connect: DEFAULT_CONNECT_CONFIG,
} as RuntimePowerhouseConfig);

// One module load for the view and the store, as on a page load.
const load = async () => {
  vi.resetModules();
  const [view, store] = await Promise.all([
    import("./appearance.js"),
    import("../../hooks/home-tiles-preferences.js"),
  ]);
  return { Appearance: view.Appearance, store };
};

const stored = (key: string) =>
  JSON.parse(localStorage.getItem(key) ?? "null") as {
    iconSize?: string;
    showDriveApp?: boolean;
  } | null;

beforeEach(() => localStorage.clear());

describe("Appearance settings", () => {
  it("shows the three sizes and the app name switch", async () => {
    const { Appearance } = await load();
    render(<Appearance />);
    for (const name of ["Small", "Medium", "Large"]) {
      expect(screen.getByRole("radio", { name })).toBeTruthy();
    }
    expect(
      (screen.getByRole("radio", { name: "Small" }) as HTMLInputElement)
        .checked,
    ).toBe(true);
    const toggle = screen.getByRole("switch", {
      name: "Show the app under the drive name",
    }) as HTMLInputElement;
    expect(toggle.checked).toBe(true);
  });

  it("stores the size someone picks", async () => {
    const { Appearance, store } = await load();
    render(<Appearance />);
    fireEvent.click(screen.getByRole("radio", { name: "Large" }));
    expect(stored(store.HOME_TILES_STORAGE_KEY)?.iconSize).toBe("large");
    expect(
      (screen.getByRole("radio", { name: "Large" }) as HTMLInputElement)
        .checked,
    ).toBe(true);
  });

  it("stores whether the app shows under the drive name", async () => {
    const { Appearance, store } = await load();
    render(<Appearance />);
    fireEvent.click(
      screen.getByRole("switch", { name: "Show the app under the drive name" }),
    );
    expect(stored(store.HOME_TILES_STORAGE_KEY)?.showDriveApp).toBe(false);
  });
});
