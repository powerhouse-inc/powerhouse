import { getRuntimeConfig } from "@powerhousedao/connect-core/runtime-config";
import { useSyncExternalStore } from "react";

/**
 * Whether a phone shows the drives in a dock under the page, instead of a row
 * above it. One person's choice, kept in this browser, per deployment.
 */
export const phoneDockStorageKey = () =>
  `${getRuntimeConfig().connect.app?.basePath ?? "/"}:phoneDock`;

// Read on first use: this module can load before Connect's config.
let current: boolean | undefined;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

function getPhoneDock(): boolean {
  if (current === undefined) {
    try {
      current = localStorage.getItem(phoneDockStorageKey()) === "true";
    } catch {
      current = false;
    }
  }
  return current;
}

// Another tab of this Connect changed it, or cleared storage (key null).
if (typeof window !== "undefined") {
  window.addEventListener("storage", ({ key, newValue }) => {
    if (key !== null && key !== phoneDockStorageKey()) return;
    current = key !== null && newValue === "true";
    notify();
  });
}

export function setPhoneDock(on: boolean) {
  current = on;
  try {
    if (on) localStorage.setItem(phoneDockStorageKey(), "true");
    else localStorage.removeItem(phoneDockStorageKey());
  } catch {
    // Storage refused (private mode, quota): the choice holds for this session.
  }
  notify();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const usePhoneDock = () =>
  useSyncExternalStore(subscribe, getPhoneDock, () => false);
