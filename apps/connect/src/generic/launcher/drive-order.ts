import { getRuntimeConfig } from "@powerhousedao/connect-core/runtime-config";
import { useSyncExternalStore } from "react";

/**
 * The order one person gave their drives, as drive ids. Kept in this browser,
 * per deployment, like the home page preferences. Empty: as Connect lists them.
 */
export const driveOrderStorageKey = () =>
  `${getRuntimeConfig().connect.app?.basePath ?? "/"}:driveOrder`;

const NO_ORDER: readonly string[] = [];

/** A stored value as an order; anything unreadable is none. */
export function readDriveOrder(raw: string | null): readonly string[] {
  try {
    const stored: unknown = raw === null ? null : JSON.parse(raw);
    return Array.isArray(stored) && stored.every((id) => typeof id === "string")
      ? stored
      : NO_ORDER;
  } catch {
    return NO_ORDER;
  }
}

function readStored(): readonly string[] {
  try {
    return readDriveOrder(localStorage.getItem(driveOrderStorageKey()));
  } catch {
    return NO_ORDER;
  }
}

// Read on first use: this module can load before Connect's config.
let current: readonly string[] | undefined;
const getOrder = () => (current ??= readStored());
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

// Another tab of this Connect changed it, or cleared storage (key null).
if (typeof window !== "undefined") {
  window.addEventListener("storage", ({ key, newValue }) => {
    if (key !== null && key !== driveOrderStorageKey()) return;
    current = key === null ? NO_ORDER : readDriveOrder(newValue);
    notify();
  });
}

/** Changes the order, for this tab now and for the next visit. */
export function setDriveOrder(order: readonly string[]) {
  current = order;
  try {
    if (order.length > 0)
      localStorage.setItem(driveOrderStorageKey(), JSON.stringify(order));
    else localStorage.removeItem(driveOrderStorageKey());
  } catch {
    // Storage refused (private mode, quota): the order holds for this session.
  }
  notify();
}

export function useDriveOrder(): readonly string[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getOrder,
    getOrder,
  );
}

/** `drives` in `order`; those it does not name follow, as they came. */
export function sortDrives<T extends { header: { id: string } }>(
  drives: T[],
  order: readonly string[],
): T[] {
  if (order.length === 0) return drives;
  const rank = new Map(order.map((id, index) => [id, index]));
  const rankOf = (drive: T) => rank.get(drive.header.id) ?? order.length;
  return [...drives].sort((a, b) => rankOf(a) - rankOf(b));
}

/** `ids` with `id` moved to `index`. */
export function moveId(
  ids: readonly string[],
  id: string,
  index: number,
): string[] {
  const rest = ids.filter((other) => other !== id);
  rest.splice(Math.max(0, Math.min(index, rest.length)), 0, id);
  return rest;
}
