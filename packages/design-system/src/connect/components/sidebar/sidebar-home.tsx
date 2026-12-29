import { Icon } from "#design-system";
import { twMerge } from "tailwind-merge";
import { useConnectBranding } from "../branding/connect-branding.js";
import { ConnectTooltip, ConnectTooltipProvider } from "../tooltip/tooltip.js";

/** The app's logo, which leads home. */
export function SidebarHome(props: {
  onClick: ((event: React.MouseEvent<HTMLButtonElement>) => void) | undefined;
  /** Home is what shows. */
  current?: boolean;
  className?: string;
}) {
  const { onClick, current, className } = props;
  // The branding's app icon (its 64 px variant); the Connect mark otherwise.
  const appLogoSrc = useConnectBranding().icon;
  return (
    // The loading screen shows it before the app brings its provider.
    <ConnectTooltipProvider>
      <ConnectTooltip
        content="Home"
        side="right"
        sideOffset={12}
        className="border-none bg-primary px-3 py-2 text-sm text-primary-foreground max-sm:hidden"
      >
        <button
          aria-label="Home"
          aria-current={current ? "page" : undefined}
          type="button"
          className={twMerge(
            "relative flex size-12 shrink-0 cursor-pointer items-center justify-center rounded-xl text-foreground outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:bg-sidebar-accent max-sm:group-data-[phone=top]/connect:bg-transparent! max-sm:group-data-[phone=dock]/connect:aria-[current=page]:bg-foreground/10",
            !onClick && "cursor-wait",
            className,
          )}
          onClick={onClick}
        >
          {appLogoSrc ? (
            <img
              alt=""
              className="object-contain"
              src={appLogoSrc}
              width={26}
              height={26}
            />
          ) : (
            <Icon name="ConnectSmall" size={26} />
          )}
          {/* On a phone the drives are out of sight: something in one is new. */}
          <span
            aria-hidden
            className="absolute top-2 right-2 hidden size-2.5 rounded-full bg-destructive ring-2 ring-sidebar group-data-[phone=top]/connect:group-has-[a:not([aria-current])_[data-slot=drive-badge]]/connect:max-sm:block"
          />
        </button>
      </ConnectTooltip>
    </ConnectTooltipProvider>
  );
}
