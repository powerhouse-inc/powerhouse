import type { DocumentDriveDocument } from "@powerhousedao/shared/document-drive";
import type { ReactNode } from "react";
import { lazy, Suspense, useState } from "react";
import { twMerge } from "tailwind-merge";
import type { LauncherMenu } from "./drive-menu.js";
import { moveId, setDriveOrder } from "./drive-order.js";
import { useLauncherDrag } from "./use-launcher-drag.js";

// Not with the sidebar, which a project can load before Connect has its config.
const loadMenu = () => import("./drive-menu.js");
const DriveMenu = lazy(() =>
  loadMenu().then(({ DriveMenu }) => ({ default: DriveMenu })),
);

/** A held tile lifts off the page; a pressed one gives in a little. */
const LIFT = {
  pressed: "scale-[0.96] duration-200",
  lifted: "scale-[1.08] opacity-95 drop-shadow-2xl duration-200",
  settling: "duration-300",
};

/**
 * Drives as on a phone's home screen: drag to rearrange, and a menu on a
 * right-click, a hold or the menu key. `drives` come in the person's order.
 */
export function DriveLauncher(props: {
  drives: DocumentDriveDocument[];
  /** In the sidebar: a tile stays on the line of the list. */
  contained?: boolean;
  children: (drive: DocumentDriveDocument) => ReactNode;
}) {
  const { drives, contained = false, children } = props;
  const [menu, setMenu] = useState<LauncherMenu>();
  // Those that opened stay: a menu's dialog outlives the menu.
  const [opened, setOpened] = useState<readonly string[]>([]);
  const ids = drives.map((drive) => drive.header.id);
  const openMenu = (id: string, slot: HTMLElement, at: LauncherMenu["at"]) => {
    // One below the other, or side by side: the sidebar is a row on a phone.
    const neighbour = slot.previousElementSibling ?? slot.nextElementSibling;
    const vertical =
      contained &&
      neighbour?.getBoundingClientRect().left ===
        slot.getBoundingClientRect().left;
    setOpened((before) => (before.includes(id) ? before : [...before, id]));
    setMenu({ id, at, vertical });
  };
  const { order, active, slotProps, captureTiles } = useLauncherDrag({
    ids,
    contained,
    onReorder: setDriveOrder,
    onHold: (id, slot) => {
      // Beside the finger, not under it.
      const rect = slot.getBoundingClientRect();
      openMenu(id, slot, { x: rect.left + 8, y: rect.bottom });
    },
  });
  const byId = new Map(drives.map((drive) => [drive.header.id, drive]));
  const isArranging = active?.phase === "lifted";

  return order.flatMap((id) => {
    const drive = byId.get(id);
    if (!drive) return [];
    const phase = active?.id === id ? active.phase : undefined;
    const isMenuOpen = menu?.id === id;
    return (
      <div
        key={id}
        data-drive-id={id}
        className={twMerge(
          "relative shrink-0 touch-manipulation select-none [-webkit-touch-callout:none]",
          (phase === "lifted" || phase === "settling") && "z-20",
          // Where it lands when let go.
          phase === "lifted" &&
            "before:absolute before:inset-1 before:rounded-2xl before:bg-foreground/5 before:ring-1 before:ring-foreground/10 before:ring-inset",
        )}
        {...slotProps(id)}
        onPointerEnter={() => void loadMenu()}
        onContextMenu={(event) => {
          event.preventDefault();
          // A finger's hold is ours; the browser reports it as this event too.
          if (active || isTouch(event)) return;
          const { clientX, clientY, currentTarget } = event;
          const rect = currentTarget.getBoundingClientRect();
          // The menu key has no place of its own.
          const at =
            clientX || clientY
              ? { x: clientX, y: clientY }
              : { x: rect.left + 8, y: rect.bottom };
          openMenu(id, currentTarget, at);
        }}
      >
        <div className="relative will-change-transform">
          <div
            className={twMerge(
              "rounded-2xl transition-[scale,opacity,filter] ease-out motion-reduce:transition-none",
              phase && LIFT[phase],
              isMenuOpen && "scale-[1.04]",
              // No hover, tooltip or click while something is moved.
              isArranging && "pointer-events-none",
            )}
          >
            {children(drive)}
          </div>
        </div>
        {opened.includes(id) && (
          <Suspense name="DriveMenu">
            <DriveMenu
              drive={drive}
              ids={ids}
              menu={isMenuOpen ? menu : undefined}
              onMove={(to) => {
                captureTiles();
                setDriveOrder(moveId(ids, id, to));
              }}
              onClose={() => setMenu(undefined)}
            />
          </Suspense>
        )}
      </div>
    );
  });
}

const isTouch = ({ nativeEvent }: React.MouseEvent) =>
  (nativeEvent as PointerEvent).pointerType === "touch";
