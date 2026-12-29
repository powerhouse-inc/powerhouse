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

/** A phone's home page is a grid of apps, elsewhere the tiles are compact. */
const isPhone =
  typeof window !== "undefined" && window.matchMedia("(width < 40rem)").matches;

/** Before anyone chose: the app's name is shown where there is room. */
export const DEFAULT_HOME_TILES: HomeTilesPreferences = {
  iconSize: isPhone ? "medium" : "small",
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

// Another tab of this Connect changed it, or cleared storage (key null).
// Listened to for the module's whole life, not only while the home page or
// the Appearance tab shows it: a tab elsewhere must not keep a stale choice
// and later write it back over the other tab's.
function onStorage(event: StorageEvent) {
  if (event.key !== null && event.key !== HOME_TILES_STORAGE_KEY) return;
  current =
    event.key === null ? DEFAULT_HOME_TILES : readHomeTiles(event.newValue);
  notify();
}
if (typeof window !== "undefined") {
  window.addEventListener("storage", onStorage);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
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
