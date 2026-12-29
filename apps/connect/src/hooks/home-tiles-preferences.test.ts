// @vitest-environment happy-dom

import { primeRuntimeConfig } from "@powerhousedao/connect-core/runtime-config";
import type { RuntimePowerhouseConfig } from "@powerhousedao/shared/connect";
import { DEFAULT_CONNECT_CONFIG } from "@powerhousedao/shared/connect";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Connect reads its config at boot, before any module that uses it.
primeRuntimeConfig({
  connect: DEFAULT_CONNECT_CONFIG,
} as RuntimePowerhouseConfig);

// The store keeps its value per module load, as Connect does per page load.
const load = async () => {
  vi.resetModules();
  return import("./home-tiles-preferences.js");
};

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("home tiles preference", () => {
  it("reads the default when nothing is stored", async () => {
    const { useHomeTilesPreferences, DEFAULT_HOME_TILES } = await load();
    const { result } = renderHook(() => useHomeTilesPreferences());
    expect(result.current[0]).toEqual({
      iconSize: "small",
      showDriveApp: true,
    });
    expect(DEFAULT_HOME_TILES).toEqual({
      iconSize: "small",
      showDriveApp: true,
    });
  });

  it("starts with bigger icons on a phone, until another size is chosen", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query) => ({ matches: query === "(width < 40rem)" }) as MediaQueryList,
    );
    const { DEFAULT_HOME_TILES, readHomeTiles } = await load();
    expect(DEFAULT_HOME_TILES.iconSize).toBe("medium");
    expect(readHomeTiles('{"iconSize":"small"}').iconSize).toBe("small");
  });

  it("reads the default from corrupt or foreign data", async () => {
    const { readHomeTiles, DEFAULT_HOME_TILES } = await load();
    for (const raw of ["{", "null", "42", '"large"']) {
      expect(readHomeTiles(raw)).toEqual(DEFAULT_HOME_TILES);
    }
    expect(
      readHomeTiles(JSON.stringify({ iconSize: "huge", showDriveApp: "yes" })),
    ).toEqual(DEFAULT_HOME_TILES);
    expect(readHomeTiles(JSON.stringify({ iconSize: "large" }))).toEqual({
      iconSize: "large",
      showDriveApp: true,
    });
  });

  it("stores a change under the deployment's key and reads it back", async () => {
    const first = await load();
    const { result } = renderHook(() => first.useHomeTilesPreferences());
    act(() => result.current[1]({ iconSize: "large", showDriveApp: false }));
    expect(result.current[0]).toEqual({
      iconSize: "large",
      showDriveApp: false,
    });
    expect(
      JSON.parse(localStorage.getItem(first.HOME_TILES_STORAGE_KEY)!),
    ).toEqual({
      iconSize: "large",
      showDriveApp: false,
    });
    // A new page load reads what was stored.
    const second = await load();
    const again = renderHook(() => second.useHomeTilesPreferences());
    expect(again.result.current[0].iconSize).toBe("large");
  });

  it("applies a change for the session when storage refuses it", async () => {
    const { useHomeTilesPreferences } = await load();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("quota", "QuotaExceededError");
    });
    const { result } = renderHook(() => useHomeTilesPreferences());
    act(() => result.current[1]({ iconSize: "medium" }));
    expect(result.current[0].iconSize).toBe("medium");
  });

  it("takes a change made in another tab", async () => {
    const { useHomeTilesPreferences, HOME_TILES_STORAGE_KEY } = await load();
    const { result } = renderHook(() => useHomeTilesPreferences());
    const value = JSON.stringify({ iconSize: "large", showDriveApp: false });
    act(() => {
      localStorage.setItem(HOME_TILES_STORAGE_KEY, value);
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: HOME_TILES_STORAGE_KEY,
          newValue: value,
        }),
      );
    });
    expect(result.current[0]).toEqual({
      iconSize: "large",
      showDriveApp: false,
    });
  });

  it("takes another tab's change made while nothing here showed the choice", async () => {
    const { useHomeTilesPreferences, HOME_TILES_STORAGE_KEY } = await load();
    const value = JSON.stringify({ iconSize: "large", showDriveApp: false });
    // This tab is on a drive: no home page, no Appearance tab.
    localStorage.setItem(HOME_TILES_STORAGE_KEY, value);
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: HOME_TILES_STORAGE_KEY,
        newValue: value,
      }),
    );
    const { result } = renderHook(() => useHomeTilesPreferences());
    expect(result.current[0]).toEqual({
      iconSize: "large",
      showDriveApp: false,
    });
  });

  it("goes back to the default when another tab clears storage", async () => {
    const { useHomeTilesPreferences, setHomeTilesPreferences } = await load();
    setHomeTilesPreferences({ iconSize: "large" });
    const { result } = renderHook(() => useHomeTilesPreferences());
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: null }));
    });
    expect(result.current[0]).toEqual({
      iconSize: "small",
      showDriveApp: true,
    });
  });

  it("keys the choice by the deployment's base path", async () => {
    const { HOME_TILES_STORAGE_KEY } = await load();
    const { connectConfig } = await import("@powerhousedao/connect/config");
    expect(HOME_TILES_STORAGE_KEY).toBe(
      `${connectConfig.routerBasename}:homeTiles`,
    );
  });
});
