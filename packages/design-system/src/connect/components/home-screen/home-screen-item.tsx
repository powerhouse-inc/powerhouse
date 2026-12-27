import { Icon } from "#design-system";
import type { DriveBadge } from "@powerhousedao/shared/document-model";
import { twMerge } from "tailwind-merge";
import {
  badgedName,
  DriveBadgeMark,
  showsDriveBadge,
} from "../drive-badge/drive-badge.js";

/** A home tile's size. "small" is the compact tile; medium and large grow the
 * icon and the tile with the screen. */
export type HomeScreenItemSize = "small" | "medium" | "large";

// The icon box per size. The icon passed in is scaled to fill it, so a drive's
// 32px icon image and a built-in glyph both show at the tile's size.
const ICON_BOX: Record<Exclude<HomeScreenItemSize, "small">, string> = {
  medium: "size-14 sm:size-16",
  large: "size-20 sm:size-24 lg:size-32",
};

type HomeScreenItemProps = {
  readonly icon?: React.JSX.Element;
  readonly title: string;
  readonly description?: string;
  readonly containerClassName?: string;
  /** Default "small": the compact tile. */
  readonly size?: HomeScreenItemSize;
  readonly shareable?: boolean;
  /** Renders a real link; `onClick` can still take plain clicks in-app. */
  readonly href?: string;
  /** Marks the link to what shows now. */
  readonly "aria-current"?: "page";
  // Method syntax keeps handlers typed for the former div element assignable.
  onClick?(this: void, event: React.MouseEvent<HTMLElement>): void;
  /** Called on hover or touch, before a likely click. */
  readonly onPreload?: () => void;
  /** A number or unread mark on the icon's corner, e.g. from the drive's app. */
  readonly badge?: DriveBadge | null;
};
export const HomeScreenItem = function HomeScreenItem(
  props: HomeScreenItemProps,
) {
  const {
    icon,
    title,
    description,
    containerClassName,
    shareable,
    href,
    onClick,
    onPreload,
    badge,
    size = "small",
  } = props;
  const Element = href ? "a" : "div";
  const grown = size !== "small";
  return (
    <Element
      href={href}
      aria-current={href ? props["aria-current"] : undefined}
      className={twMerge(
        grown
          ? "relative flex w-28 cursor-pointer flex-col items-center justify-start overflow-hidden rounded-xl p-3 text-center text-sm text-foreground hover:hover-effect max-sm:w-full max-sm:px-1 sm:w-36 lg:w-44"
          : // On a phone an app icon in a grid; elsewhere the compact tile.
            "relative flex h-24 w-40 cursor-pointer flex-col items-center justify-center overflow-hidden rounded-md p-2 text-center text-sm text-foreground hover:hover-effect max-sm:h-auto max-sm:w-full max-sm:justify-start max-sm:rounded-2xl max-sm:px-0.5",
        containerClassName,
        onClick && "cursor-pointer",
      )}
      onClick={onClick}
      onMouseEnter={onPreload}
      onTouchStart={onPreload}
      onFocus={href ? onPreload : undefined}
    >
      {grown ? (
        // The badge sits beside the icon box, whose children are all stretched.
        <div className="relative mx-auto mb-2 shrink-0">
          <div
            className={twMerge(
              // `!`: the design system's Icon sizes itself inline.
              "flex items-center justify-center *:size-full! *:object-contain",
              ICON_BOX[size],
            )}
          >
            {icon || (
              <div className="flex items-center justify-center rounded-2xl bg-primary text-2xl font-semibold text-primary-foreground sm:text-3xl lg:text-5xl">
                {title.slice(0, 1).toUpperCase()}
              </div>
            )}
          </div>
          <DriveBadgeMark badge={badge} />
        </div>
      ) : (
        <div className="mx-auto pb-2">
          <div className="relative max-sm:[&>*:first-child]:size-10! max-sm:[&>*:first-child]:object-contain">
            {icon || (
              <div className="size-8 items-center justify-center rounded-lg bg-primary pt-1">
                <span className="w-6 text-primary-foreground">
                  {title.slice(0, 1).toUpperCase()}
                </span>
              </div>
            )}
            <DriveBadgeMark badge={badge} />
          </div>
        </div>
      )}
      <div className="w-full max-w-full">
        <h3
          className={
            grown
              ? "line-clamp-2 w-full max-w-full px-1 wrap-break-word text-foreground max-sm:px-0 max-sm:text-xs/tight max-sm:font-medium"
              : "w-full max-w-full truncate px-2 text-foreground max-sm:line-clamp-2 max-sm:px-0 max-sm:text-xs/tight max-sm:font-medium max-sm:wrap-break-word max-sm:whitespace-normal"
          }
        >
          {title}
          {showsDriveBadge(badge) && (
            <span className="sr-only">
              {badgedName(title, badge).slice(title.length)}
            </span>
          )}
        </h3>
        {description && (
          <p
            className={twMerge(
              "text-muted-foreground max-sm:text-xs/tight",
              // Four in a row leave no room for it.
              size !== "large" && "max-sm:hidden",
            )}
          >
            {description}
          </p>
        )}
      </div>
      {shareable && (
        <div className="absolute top-0 left-2 mb-2">
          <Icon name="PeopleFill" width={12} height={12} />
        </div>
      )}
    </Element>
  );
};
