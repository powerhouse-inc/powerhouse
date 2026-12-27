import { useEffect, useState } from "react";

/** Less than this is a finger resting, not reading on. */
const MOVED_PX = 8;
/** The dock's own change moves the page; that is not reading either. */
const SETTLE_MS = 400;

/**
 * Whether the dock should give its room to the page: on the way down, not on
 * the way back up. Drive apps scroll in boxes of their own, so it listens for
 * any that does. `page` changes when another page shows: the dock is back.
 */
export function useSlimDock(enabled: boolean, page: string | undefined) {
  const [slim, setSlim] = useState(false);
  useEffect(() => {
    setSlim(false);
    if (!enabled) return;
    const last = new WeakMap<Element, number>();
    let quietUntil = 0;
    const onScroll = ({ target }: Event) => {
      if (!(target instanceof Element)) return;
      // The dock itself scrolls too, sideways.
      if (target.closest("[data-connect-sidebar]")) return;
      const { scrollTop, scrollHeight, clientHeight } = target;
      const before = last.get(target) ?? 0;
      if (performance.now() < quietUntil) {
        last.set(target, scrollTop);
        return;
      }
      if (Math.abs(scrollTop - before) < MOVED_PX) return;
      last.set(target, scrollTop);
      const down = scrollTop > before;
      // Bouncing back from the end is not scrolling up.
      if (!down && scrollTop + clientHeight >= scrollHeight - 2) return;
      quietUntil = performance.now() + SETTLE_MS;
      setSlim(down);
    };
    // Scrolling does not bubble, but it can be caught on the way in.
    document.addEventListener("scroll", onScroll, true);
    return () => document.removeEventListener("scroll", onScroll, true);
  }, [enabled, page]);
  return [slim, () => setSlim(false)] as const;
}
