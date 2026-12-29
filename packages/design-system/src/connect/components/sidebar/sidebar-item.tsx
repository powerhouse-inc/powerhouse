import type { DriveBadge } from "@powerhousedao/shared/document-model";
import { useEffect, useRef } from "react";
import { twMerge } from "tailwind-merge";
import {
  badgedName,
  driveBadgeCount,
  DriveBadgeMark,
  showsDriveBadge,
} from "../drive-badge/drive-badge.js";
import { ConnectTooltip } from "../tooltip/tooltip.js";

type SidebarItemProps = {
  readonly icon?: React.JSX.Element;
  readonly title: string;
  readonly description?: string;
  readonly containerClassName?: string;
  readonly active?: boolean;
  /** Renders a real link; `onClick` can still take plain clicks in-app. */
  readonly href?: string;
  /** Marks the link to what shows now; styles it as `active` does. */
  readonly "aria-current"?: "page";
  // Method syntax keeps handlers typed for the former div element assignable.
  onClick?(this: void, event: React.MouseEvent<HTMLElement>): void;
  /** Called on hover or touch, before a likely click. */
  readonly onPreload?: () => void;
  /** A number on the icon, or an unread mark at the strip's edge. */
  readonly badge?: DriveBadge | null;
};
export const SidebarItem = function SidebarItem(props: SidebarItemProps) {
  const {
    icon,
    title,
    description,
    containerClassName,
    active,
    href,
    onClick,
    onPreload,
    badge,
  } = props;
  const Element = href ? "a" : onClick ? "button" : "div";
  const current = href ? props["aria-current"] : undefined;
  const open = active || current === "page";
  const itemRef = useRef<HTMLElement>(null);
  // The strip scrolls when it's full; the open item stays in view.
  useEffect(() => {
    if (open) {
      itemRef.current?.scrollIntoView?.({
        block: "nearest",
        inline: "nearest",
      });
    }
  }, [open]);
  return (
    <ConnectTooltip
      content={
        description ? (
          <>
            <span className="block font-medium">{title}</span>
            <span className="block opacity-80">{description}</span>
          </>
        ) : (
          title
        )
      }
      side="right"
      sideOffset={12}
      className="border-none bg-primary px-3 py-2 text-sm text-primary-foreground"
    >
      <Element
        ref={itemRef as React.Ref<never>}
        href={href}
        type={Element === "button" ? "button" : undefined}
        // The strip shows only icons: the name and description are for assistive tech.
        aria-label={badgedName(title, badge)}
        aria-description={description}
        aria-current={current}
        className={twMerge(
          // On a phone the items share one row, which scrolls: they keep their size.
          "group/sidebar-item relative flex cursor-pointer flex-col items-center justify-center rounded-xl text-center text-sm text-foreground outline-none hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-ring max-sm:shrink-0",
          containerClassName,
          "aria-[current=page]:bg-sidebar-accent aria-[current=page]:text-sidebar-accent-foreground max-sm:aria-[current=page]:bg-foreground/10",
          active &&
            "bg-sidebar-accent text-sidebar-accent-foreground max-sm:bg-foreground/10",
          onClick && "cursor-pointer",
        )}
        onClick={onClick}
        onMouseEnter={onPreload}
        onTouchStart={onPreload}
        onFocus={href ? onPreload : undefined}
      >
        <div
          className={twMerge(
            "absolute top-1/2 -left-2 hidden h-10 w-1 -translate-y-1/2 rounded-r-sm bg-info group-aria-[current=page]/sidebar-item:block max-sm:hidden!",
            active && "block",
          )}
        />
        <div
          className={twMerge(
            "absolute top-1/2 -left-2 h-6 w-1 -translate-y-1/2 rounded-r-sm bg-secondary opacity-0 transition-opacity group-hover/sidebar-item:opacity-100 group-aria-[current=page]/sidebar-item:hidden max-sm:hidden",
            active && "hidden",
          )}
        />
        {showsDriveBadge(badge) && !active && (
          // Discord's unread bar: it grows on hover and gives way to the open item's.
          <div
            data-slot="unread-mark"
            className="absolute top-1/2 -left-2 h-2 w-1 -translate-y-1/2 rounded-r-sm bg-foreground transition-all group-hover/sidebar-item:h-6 group-aria-[current=page]/sidebar-item:hidden max-sm:hidden"
          />
        )}
        <div className="mx-auto p-2 max-sm:px-2.5 max-sm:group-data-[phone=top]/connect:pt-3 max-sm:group-data-[phone=top]/connect:[&_img]:size-12! max-sm:group-data-[phone=top]/connect:[&_svg]:size-12!">
          <div className="relative">
            {icon || (
              <div
                aria-hidden
                className="flex size-8 items-center justify-center rounded-lg bg-primary"
              >
                <span className="text-sm font-medium text-primary-foreground">
                  {title.slice(0, 1).toUpperCase()}
                </span>
              </div>
            )}
            {driveBadgeCount(badge) ? (
              // Smaller than a tile's: the strip's icons are small.
              <DriveBadgeMark
                badge={badge}
                className="-right-2.5 -bottom-1.5 h-4 min-w-4 px-1 text-[10px] leading-4"
              />
            ) : (
              // Small screens hide the edge bars, so a dot marks unread there.
              <DriveBadgeMark badge={badge} className="sm:hidden" />
            )}
          </div>
        </div>
        {/* Drawn, not written: the item is named already, and hidden text is
            still found by a search for the name. */}
        <span
          aria-hidden
          data-label={title}
          className="line-clamp-2 hidden w-full px-1 pb-2 text-xs/tight font-medium wrap-anywhere before:content-[attr(data-label)] max-sm:group-data-[phone=top]/connect:block"
        />
      </Element>
    </ConnectTooltip>
  );
};
