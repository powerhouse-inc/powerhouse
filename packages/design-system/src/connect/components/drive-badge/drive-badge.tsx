import type { DriveBadge } from "@powerhousedao/shared/document-model";
import { twMerge } from "tailwind-merge";

/** The number a badge shows: none for 0 or less, and 99+ past 99. */
export function driveBadgeCount(
  badge: DriveBadge | null | undefined,
): string | null {
  const count = Math.floor(badge?.count ?? 0);
  if (!(count > 0)) return null;
  return count > 99 ? "99+" : String(count);
}

/** Whether a badge shows anything: a number, or an unread mark. */
export function showsDriveBadge(badge: DriveBadge | null | undefined): boolean {
  return driveBadgeCount(badge) !== null || !!badge?.unread;
}

/** An item's name with what its badge means, as assistive tech reads it. */
export function badgedName(
  title: string,
  badge: DriveBadge | null | undefined,
): string {
  if (!showsDriveBadge(badge)) return title;
  const count = driveBadgeCount(badge);
  const meaning = badge?.label || (count ? `${count} new` : "unread");
  return `${title}, ${meaning}`;
}

type DriveBadgeMarkProps = {
  readonly badge: DriveBadge | null | undefined;
  /** Show a dot when there is no number. Off where another mark shows it. */
  readonly dot?: boolean;
  readonly className?: string;
};

/**
 * A drive's badge on the corner of its icon: a red number, or a dot when the
 * drive only has something unread. Place it in a `relative` box around the
 * icon. It is hidden from assistive tech: the item's name carries its meaning.
 */
export function DriveBadgeMark({
  badge,
  dot = true,
  className,
}: DriveBadgeMarkProps) {
  const count = driveBadgeCount(badge);
  if (count) {
    return (
      <span
        aria-hidden
        data-slot="drive-badge"
        className={twMerge(
          "pointer-events-none absolute -right-1.5 -bottom-1 h-5 min-w-5 rounded-full bg-destructive px-1.5 text-center text-xs leading-5 font-semibold text-destructive-foreground tabular-nums ring-2 ring-background",
          className,
        )}
      >
        {count}
      </span>
    );
  }
  if (dot && badge?.unread) {
    return (
      <span
        aria-hidden
        data-slot="drive-badge"
        className={twMerge(
          "pointer-events-none absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-foreground ring-2 ring-background",
          className,
        )}
      />
    );
  }
  return null;
}
