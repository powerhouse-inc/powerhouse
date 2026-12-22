// What each drive's badge counts, by drive and by the item that shows it: a
// drive on the home page and in the sidebar has two, and counts once.
const counts = new Map<string, Map<string, number>>();
const listeners = new Set<() => void>();
let total = 0;

function update() {
  let next = 0;
  for (const items of counts.values()) next += Math.max(...items.values());
  if (next === total) return;
  total = next;
  for (const listener of listeners) listener();
}

/** Adds a drive's count to the total, until the returned function is called. */
export function reportDriveBadge(
  driveId: string,
  itemId: string,
  count: number,
): () => void {
  const items = counts.get(driveId) ?? new Map<string, number>();
  counts.set(driveId, items);
  items.set(itemId, count);
  update();
  return () => {
    items.delete(itemId);
    if (items.size === 0 && counts.get(driveId) === items) {
      counts.delete(driveId);
    }
    update();
  };
}

/** Watches the total; for `useSyncExternalStore`. */
export function subscribeBadgeTotal(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getBadgeTotal(): number {
  return total;
}
