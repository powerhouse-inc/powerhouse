import { reportDriveBadge } from "@powerhousedao/connect/utils";
import type {
  DriveBadge,
  EditorModule,
  PHDocument,
  UseDriveBadge,
} from "@powerhousedao/shared/document-model";
import { childLogger } from "document-model";
import { type ReactNode, useEffect, useId, useState } from "react";
import { ErrorBoundary } from "react-error-boundary";

const logger = childLogger(["Connect", "DriveBadge"]);

/** Calls the app's hook and reports what it returns; renders nothing. */
function BadgeProbe(props: {
  useBadge: UseDriveBadge;
  drive: PHDocument;
  onBadge: (badge: DriveBadge | null) => void;
}) {
  const { useBadge, drive, onBadge } = props;
  const badge = useBadge(drive);
  const count = badge?.count;
  const unread = badge?.unread;
  const label = badge?.label;
  useEffect(() => {
    const shows = (count ?? 0) > 0 || !!unread;
    onBadge(shows ? { count, unread, label } : null);
  }, [count, unread, label, onBadge]);
  // Unmounted, by a change of app or by an error, the drive has no badge.
  useEffect(() => () => onBadge(null), [onBadge]);
  return null;
}

/**
 * The badge a drive's app gives it through the app's `useDriveBadge` hook,
 * and `probe`, which calls that hook: render it anywhere inside the item.
 * The hook runs in its own error boundary, so if it throws the drive shows
 * no badge and the item itself stays. An app without the hook gives none.
 */
export function useAppDriveBadge(
  drive: PHDocument,
  module: EditorModule | undefined,
): { badge: DriveBadge | null; probe: ReactNode } {
  const [badge, setBadge] = useState<DriveBadge | null>(null);
  const itemId = useId();
  const driveId = drive.header.id;
  const count = badge?.count ?? 0;
  // For the count on the app's icon and in the title.
  useEffect(
    () => (count > 0 ? reportDriveBadge(driveId, itemId, count) : undefined),
    [driveId, itemId, count],
  );
  const useBadge = module?.useDriveBadge;
  if (!module || !useBadge) return { badge: null, probe: null };
  return {
    badge,
    probe: (
      <ErrorBoundary
        // A different app is a different hook: start over with it.
        key={module.config.id}
        fallback={null}
        onError={(error) =>
          logger.warn(
            `The ${module.config.name} app's drive badge failed: ${error.message}`,
          )
        }
      >
        <BadgeProbe useBadge={useBadge} drive={drive} onBadge={setBadge} />
      </ErrorBoundary>
    ),
  };
}
