import { getRuntimeConfig } from "@powerhousedao/connect-core/runtime-config";
import { useSyncExternalStore } from "react";

/** Where a phone has Connect's menu. Apps count on the bottom: a chat takes
 * the bar's room, and brings it back with its own menu. */
export type PhoneMenu = "bottom" | "top";

/** One person's choice, kept in this browser, per deployment. */
export const phoneMenuStorageKey = () =>
  `${getRuntimeConfig().connect.app?.basePath ?? "/"}:phoneMenu`;

const toPhoneMenu = (raw: string | null): PhoneMenu =>
  raw === "top" ? "top" : "bottom";

// Read on first use: this module can load before Connect's config.
let current: PhoneMenu | undefined;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

function getPhoneMenu(): PhoneMenu {
  if (current === undefined) {
    try {
      current = toPhoneMenu(localStorage.getItem(phoneMenuStorageKey()));
    } catch {
      current = "bottom";
    }
  }
  return current;
}

// Another tab of this Connect changed it, or cleared storage (key null).
if (typeof window !== "undefined") {
  window.addEventListener("storage", ({ key, newValue }) => {
    if (key !== null && key !== phoneMenuStorageKey()) return;
    current = toPhoneMenu(key === null ? null : newValue);
    notify();
  });
}

export function setPhoneMenu(menu: PhoneMenu) {
  current = menu;
  try {
    localStorage.setItem(phoneMenuStorageKey(), menu);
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

export const usePhoneMenu = () =>
  useSyncExternalStore(subscribe, getPhoneMenu, () => "bottom" as const);
