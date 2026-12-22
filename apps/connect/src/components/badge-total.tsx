import {
  getBadgeTotal,
  subscribeBadgeTotal,
} from "@powerhousedao/connect/utils";
import { useEffect, useSyncExternalStore } from "react";

const MAX_SHOWN = 99;

/** The title with the count in front, in place of an earlier one. */
export function titleWithBadge(title: string, count: number): string {
  const bare = title.replace(/^\((?:[1-9]\d?|99\+)\) /, "");
  if (count <= 0) return bare;
  return `(${count > MAX_SHOWN ? `${MAX_SHOWN}+` : count}) ${bare}`;
}

/**
 * Shows how much waits across all drives on the installed app's icon and in
 * front of the page's title. Renders nothing.
 */
export function BadgeTotal() {
  const count = useSyncExternalStore(subscribeBadgeTotal, getBadgeTotal);

  useEffect(() => {
    const { setAppBadge, clearAppBadge } = navigator as Partial<Navigator>;
    // Browsers without the API, or that refuse it, show no icon badge.
    const done =
      count > 0
        ? setAppBadge?.call(navigator, count)
        : clearAppBadge?.call(navigator);
    done?.catch(() => {});
  }, [count]);

  // Routes write the title themselves, so keep the count in front of it.
  useEffect(() => {
    const apply = () => {
      const next = titleWithBadge(document.title, count);
      if (next !== document.title) document.title = next;
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.head, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    return () => observer.disconnect();
  }, [count]);

  return null;
}
