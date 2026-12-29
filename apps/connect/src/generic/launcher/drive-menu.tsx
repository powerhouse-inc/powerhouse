import { toast } from "@powerhousedao/connect/services";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@powerhousedao/design-system";
import {
  makeDriveSlug,
  setSelectedDrive,
  showPHModal,
  useLinkProps,
  useSelectedDriveSafe,
} from "@powerhousedao/reactor-browser";
import type { DocumentDriveDocument } from "@powerhousedao/shared/document-drive";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpToLine,
  ExternalLink,
  Link,
  Settings2,
  SquareArrowOutUpRight,
  Trash2,
} from "lucide-react";
import type { ComponentType } from "react";
import { twMerge } from "tailwind-merge";
import { useDriveRemoval } from "../drive-removal.js";

export type LauncherMenu = {
  id: string;
  at: { x: number; y: number };
  /** The tiles are one below the other. */
  vertical: boolean;
};

function MenuItem(props: {
  icon: ComponentType<{ size?: number }>;
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  destructive?: boolean;
}) {
  const { icon: Icon, label, onSelect, disabled, destructive } = props;
  return (
    <DropdownMenuItem
      disabled={disabled}
      onSelect={onSelect}
      className={twMerge(
        "flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm text-foreground outline-none data-disabled:cursor-default data-disabled:opacity-40 data-highlighted:bg-accent",
        destructive && "text-destructive",
      )}
    >
      <Icon size={16} /> {label}
    </DropdownMenuItem>
  );
}

const Separator = () => (
  <div role="separator" className="my-1 border-t border-border" />
);

/** What a tile offers on a right-click, a hold, or the menu key. */
export function DriveMenu(props: {
  drive: DocumentDriveDocument;
  ids: readonly string[];
  menu: LauncherMenu | undefined;
  onMove: (to: number) => void;
  onClose: () => void;
}) {
  const { drive, ids, menu, onMove, onClose } = props;
  const vertical = menu?.vertical ?? false;
  const driveId = drive.header.id;
  const index = ids.indexOf(driveId);
  const [selected] = useSelectedDriveSafe();
  const link = useLinkProps({ driveSlug: makeDriveSlug(drive) }, () =>
    setSelectedDrive(drive),
  );
  const removal = useDriveRemoval(drive, () => {
    if (selected?.header.id === driveId) setSelectedDrive(undefined);
  });
  const address = () => new URL(link.href, window.location.href).href;

  return (
    <>
      <DropdownMenu
        open={menu !== undefined}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <DropdownMenuTrigger asChild>
          {/* Where the menu opens: the pointer, not the tile. */}
          <span
            aria-hidden
            className="pointer-events-none fixed size-0"
            style={{ left: menu?.at.x ?? 0, top: menu?.at.y ?? 0 }}
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="z-50 min-w-52 origin-(--radix-dropdown-menu-content-transform-origin) rounded-xl border border-border bg-popover p-1 shadow-xl transition-[opacity,scale] duration-150 ease-out motion-reduce:transition-none starting:scale-95 starting:opacity-0"
          // The tile\x27s own handlers would take these for theirs.
          onClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
          onContextMenu={(event) => event.preventDefault()}
        >
          <MenuItem
            icon={SquareArrowOutUpRight}
            label="Open"
            onSelect={() => setSelectedDrive(drive)}
          />
          <MenuItem
            icon={ExternalLink}
            label="Open in new tab"
            onSelect={() => window.open(address(), "_blank", "noopener")}
          />
          <MenuItem
            icon={Link}
            label="Copy link"
            onSelect={() => {
              navigator.clipboard.writeText(address()).then(
                () => toast("Link copied", { type: "connect-success" }),
                (error: unknown) => console.error("Could not copy:", error),
              );
            }}
          />
          {ids.length > 1 && (
            <>
              <Separator />
              <MenuItem
                icon={ArrowUpToLine}
                label="Move to first position"
                disabled={index === 0}
                onSelect={() => onMove(0)}
              />
              <MenuItem
                icon={vertical ? ArrowUp : ArrowLeft}
                label={vertical ? "Move up" : "Move left"}
                disabled={index === 0}
                onSelect={() => onMove(index - 1)}
              />
              <MenuItem
                icon={vertical ? ArrowDown : ArrowRight}
                label={vertical ? "Move down" : "Move right"}
                disabled={index === ids.length - 1}
                onSelect={() => onMove(index + 1)}
              />
            </>
          )}
          <Separator />
          <MenuItem
            icon={Settings2}
            label="Drive settings…"
            onSelect={() => showPHModal({ type: "driveSettings", driveId })}
          />
          {removal.canRemove && (
            <MenuItem
              icon={Trash2}
              label="Remove from this browser…"
              destructive
              disabled={removal.isRemoving}
              onSelect={removal.ask}
            />
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {removal.dialog}
    </>
  );
}
