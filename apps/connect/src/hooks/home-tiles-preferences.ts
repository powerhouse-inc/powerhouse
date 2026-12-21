import { connectConfig } from "@powerhousedao/connect/config";
import type { HomeScreenItemSize } from "@powerhousedao/design-system/connect";
import { useSyncExternalStore } from "react";

/**
 * How one person wants the home page's drive tiles: their icon size, and
 * whether the app shows under each drive's name. Kept in this browser, per
 * deployment (the router base path), like the cookie choice in
 * preferences-store.ts.
 */
export type HomeTilesPreferences = {
  iconSize: HomeScreenItemSize;
  showDriveApp: boolean;
};

/** Today's home page: compact tiles, app name shown. */
export const DEFAULT_HOME_TILES: HomeTilesPreferences = {
  iconSize: "small",
  showDriveApp: true,
};

export const HOME_TILES_STORAGE_KEY = `${connectConfig.routerBasename}:homeTiles`;

const SIZES: readonly HomeScreenItemSize[] = ["small", "medium", "large"];

/** A stored value as preferences; anything unreadable is the default. */
export function readHomeTiles(raw: string | null): HomeTilesPreferences {
  let stored: unknown;
  try {
    stored = raw === null ? null : JSON.parse(raw);
  } catch {
    return DEFAULT_HOME_TILES;
  }
  if (typeof stored !== "object" || stored === null) return DEFAULT_HOME_TILES;
  const { iconSize, showDriveApp } = stored as Record<string, unknown>;
  if (iconSize !== undefined && !SIZES.includes(iconSize as HomeScreenItemSize))
    return DEFAULT_HOME_TILES;
  if (showDriveApp !== undefined && typeof showDriveApp !== "boolean")
    return DEFAULT_HOME_TILES;
  return {
    iconSize:
      (iconSize as HomeScreenItemSize | undefined) ??
      DEFAULT_HOME_TILES.iconSize,
    showDriveApp: showDriveApp ?? DEFAULT_HOME_TILES.showDriveApp,
  };
}

function readStored(): HomeTilesPreferences {
  try {
    return readHomeTiles(localStorage.getItem(HOME_TILES_STORAGE_KEY));
  } catch {
    return DEFAULT_HOME_TILES;
  }
}

let current = readStored();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

// Another tab of this Connect changed it.
function onStorage(event: StorageEvent) {
  if (event.key !== HOME_TILES_STORAGE_KEY) return;
  current = readHomeTiles(event.newValue);
  notify();
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) window.addEventListener("storage", onStorage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("storage", onStorage);
  };
}

/** Changes the choice, for this tab now and for the next visit. */
export function setHomeTilesPreferences(change: Partial<HomeTilesPreferences>) {
  current = { ...current, ...change };
  try {
    localStorage.setItem(HOME_TILES_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Storage refused (private mode, quota): the choice holds for this session.
  }
  notify();
}

export function useHomeTilesPreferences() {
  const preferences = useSyncExternalStore(
    subscribe,
    () => current,
    () => current,
  );
  return [preferences, setHomeTilesPreferences] as const;
}
