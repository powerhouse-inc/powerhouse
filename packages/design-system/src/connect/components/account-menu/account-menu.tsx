import { Popover, PopoverContent, PopoverTrigger } from "#design-system/ui";
import { useTheme } from "@powerhousedao/reactor-browser";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Bug,
  Check,
  Copy,
  ExternalLink,
  LogOut,
  Monitor,
  Moon,
  Settings,
  Sun,
  User,
} from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import { useRef, useState } from "react";
import { twMerge } from "tailwind-merge";
import { useMediaQuery } from "usehooks-ts";
import { ENSAvatar } from "../ens-avatar/ens-avatar.js";

/** Tailwind's `max-sm`: where Connect's navigation takes its phone form. */
export const PHONE_QUERY = "(width < 40rem)";

export type AccountMenuProps = {
  /** Undefined while signed out. */
  address: `0x${string}` | undefined;
  ensName?: string;
  avatarUrl?: string;
  profileUrl?: string;
  onLogin: (() => void) | undefined;
  onDisconnect: (() => void) | undefined;
  onClickSettings: ((event: React.MouseEvent<HTMLElement>) => void) | undefined;
  /** Renders settings as a real link; `onClickSettings` can still take plain clicks. */
  settingsHref?: string;
  /** Marks the settings link while settings show. */
  settingsCurrent?: "page";
  showDebug?: boolean;
  onDebugClick?: () => void;
};

const THEMES = [
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
  { value: "system", label: "System", Icon: Monitor },
] as const;

const ROW =
  "flex h-9 w-full cursor-pointer items-center gap-3 rounded-md px-2 text-left text-sm font-medium text-foreground outline-none hover:bg-foreground/8 focus-visible:bg-foreground/8 aria-[current=page]:bg-foreground/8 max-sm:h-13 max-sm:rounded-xl max-sm:bg-foreground/6 max-sm:px-4 max-sm:text-base";

function Row(props: {
  icon: ComponentType<{ size?: number }>;
  onClick: (() => void) | undefined;
  children: ReactNode;
}) {
  const { icon: Icon, onClick, children } = props;
  return (
    <button
      type="button"
      className={twMerge(ROW, !onClick && "cursor-wait")}
      onClick={onClick}
    >
      <Icon size={18} /> {children}
    </button>
  );
}

function ThemeChoice() {
  const { theme, isSystem, setTheme } = useTheme();
  const chosen = isSystem ? "system" : theme;
  return (
    <fieldset className="flex gap-0.5 rounded-lg bg-foreground/6 p-0.5 max-sm:rounded-xl max-sm:p-1">
      <legend className="sr-only">Theme</legend>
      {THEMES.map(({ value, label, Icon }) => (
        <label
          key={value}
          className={twMerge(
            "flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md text-xs font-medium text-foreground transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring max-sm:h-11 max-sm:rounded-lg max-sm:text-sm",
            chosen === value && "bg-foreground/12",
          )}
        >
          <input
            type="radio"
            name="account-menu-theme"
            className="sr-only"
            checked={chosen === value}
            onChange={() => setTheme(value)}
          />
          <Icon size={15} aria-hidden /> {label}
        </label>
      ))}
    </fieldset>
  );
}

const shortAddress = (address: string) =>
  `${address.slice(0, 6)}…${address.slice(-4)}`;

function Person(props: AccountMenuProps & { address: `0x${string}` }) {
  const { address, ensName, avatarUrl, profileUrl } = props;
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(address).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      },
      (error: unknown) => console.error("Could not copy the address:", error),
    );
  };
  return (
    <div className="flex items-center gap-3 p-2 max-sm:px-1 max-sm:pb-4">
      <span className="flex max-sm:hidden">
        <ENSAvatar address={address} avatarUrl={avatarUrl} size="40px" />
      </span>
      <span className="flex sm:hidden">
        <ENSAvatar address={address} avatarUrl={avatarUrl} size="56px" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold max-sm:text-xl">
          {ensName || shortAddress(address)}
        </p>
        <button
          type="button"
          aria-label={copied ? "Address copied" : "Copy address"}
          title={address}
          className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground max-sm:min-h-8 max-sm:text-sm"
          onClick={copy}
        >
          {copied ? "Copied" : shortAddress(address)}
          {copied ? <Check size={12} /> : <Copy size={12} />}
        </button>
      </div>
      {profileUrl && (
        <a
          href={profileUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="View on Renown"
          className="flex h-11 items-center gap-2 rounded-full bg-foreground/6 px-4 text-sm font-medium sm:hidden"
        >
          Renown <ExternalLink size={14} />
        </a>
      )}
    </div>
  );
}

function MenuContent(props: AccountMenuProps & { close: () => void }) {
  const { address, profileUrl, close, onLogin, onDisconnect } = props;
  const { onClickSettings, settingsHref, settingsCurrent } = props;
  const { showDebug, onDebugClick } = props;
  const thenClose = (action: (() => void) | undefined) =>
    action &&
    (() => {
      close();
      action();
    });
  const openSettings = (event: React.MouseEvent<HTMLElement>) => {
    close();
    onClickSettings?.(event);
  };
  const settings = (
    <>
      <Settings size={18} /> Settings
    </>
  );
  return (
    <div className="flex flex-col gap-1 text-foreground max-sm:gap-3">
      {address ? (
        <Person {...props} address={address} />
      ) : (
        <div className="p-2 max-sm:px-1">
          <p className="text-sm font-semibold max-sm:text-xl">
            You are not signed in
          </p>
          <p className="mt-1 text-xs text-muted-foreground max-sm:text-sm">
            Sign in to open shared drives and to put your name on your changes.
          </p>
          <button
            type="button"
            className={twMerge(
              "mt-3 flex h-9 w-full items-center justify-center rounded-lg bg-primary text-sm font-semibold text-primary-foreground max-sm:h-12 max-sm:rounded-xl max-sm:text-base",
              onLogin ? "cursor-pointer" : "cursor-wait",
            )}
            onClick={thenClose(onLogin)}
          >
            Sign in with Renown
          </button>
        </div>
      )}
      {address && profileUrl && (
        <a
          href={profileUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={twMerge(ROW, "max-sm:hidden")}
        >
          <ExternalLink size={18} /> View on Renown
        </a>
      )}
      {settingsHref ? (
        <a
          href={settingsHref}
          aria-current={settingsCurrent}
          className={ROW}
          onClick={openSettings}
        >
          {settings}
        </a>
      ) : (
        <button type="button" className={ROW} onClick={openSettings}>
          {settings}
        </button>
      )}
      {showDebug && onDebugClick && (
        <Row icon={Bug} onClick={thenClose(onDebugClick)}>
          Debug settings
        </Row>
      )}
      <ThemeChoice />
      {address && (
        <Row icon={LogOut} onClick={thenClose(onDisconnect)}>
          Sign out
        </Row>
      )}
    </div>
  );
}

const SHEET_MS = 260;
/** Pulled further than this, the sheet closes when let go. */
const SHEET_CLOSE_PX = 90;

/** A sheet from the bottom of a phone, which a finger can pull away. */
function Sheet(props: {
  open: boolean;
  onClose: () => void;
  children: (close: () => void) => ReactNode;
}) {
  const { open, onClose, children } = props;
  const sheet = useRef<HTMLDivElement>(null);
  const from = useRef<number>(undefined);
  const moveTo = (y: string, animated: boolean) => {
    if (!sheet.current) return;
    sheet.current.style.transition = animated ? "" : "none";
    sheet.current.style.translate = `0 ${y}`;
  };
  const slideAway = () => {
    moveTo("100%", true);
    setTimeout(onClose, SHEET_MS);
  };
  const letGo = (event: React.PointerEvent, cancelled: boolean) => {
    if (from.current === undefined) return;
    const pulled = event.clientY - from.current;
    from.current = undefined;
    if (!cancelled && pulled > SHEET_CLOSE_PX) slideAway();
    else moveTo("0", true);
  };
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) slideAway();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 transition-opacity duration-250 motion-reduce:transition-none starting:opacity-0" />
        <Dialog.Content
          ref={sheet}
          aria-describedby={undefined}
          className="fixed inset-x-0 bottom-0 z-50 rounded-t-3xl bg-popover px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-popover-foreground shadow-2xl transition-[translate] duration-260 ease-out outline-none motion-reduce:transition-none starting:translate-y-full"
        >
          <Dialog.Title className="sr-only">Your account</Dialog.Title>
          <div
            className="flex h-8 touch-none items-center justify-center"
            onPointerDown={(event) => {
              from.current = event.clientY;
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (from.current === undefined) return;
              const pulled = Math.max(0, event.clientY - from.current);
              moveTo(`${pulled}px`, false);
            }}
            onPointerUp={(event) => letGo(event, false)}
            onPointerCancel={(event) => letGo(event, true)}
          >
            <span className="h-1.25 w-9.5 rounded-full bg-foreground/20" />
          </div>
          {/* A choice closes at once: what it opens is the next thing to see. */}
          {children(onClose)}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function TriggerFace({
  address,
  avatarUrl,
}: Pick<AccountMenuProps, "address" | "avatarUrl">) {
  if (address)
    return <ENSAvatar address={address} avatarUrl={avatarUrl} size="34px" />;
  return (
    <>
      {/* Words where there is room for them: in a phone's row. */}
      <span className="flex size-8.5 items-center justify-center rounded-full bg-foreground/12 text-foreground max-sm:group-data-[phone=top]/connect:hidden">
        <User size={18} />
      </span>
      <span className="hidden h-9 items-center rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground max-sm:group-data-[phone=top]/connect:flex">
        Sign in
      </span>
    </>
  );
}

/**
 * Everything about the person behind one button: their profile, settings, the
 * theme, and signing in or out. A menu beside the button; on a phone, a sheet.
 */
export function AccountMenu(props: AccountMenuProps) {
  const [open, setOpen] = useState(false);
  const phone = useMediaQuery(PHONE_QUERY, { initializeWithValue: false });
  const close = () => setOpen(false);
  const trigger = (
    <button
      type="button"
      aria-label="Open Account"
      aria-haspopup="dialog"
      className={twMerge(
        "flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring",
        // Still loading.
        !props.onLogin && !props.address && "cursor-wait",
      )}
      onClick={phone ? () => setOpen(true) : undefined}
    >
      <TriggerFace address={props.address} avatarUrl={props.avatarUrl} />
    </button>
  );
  if (phone)
    return (
      <>
        {trigger}
        <Sheet open={open} onClose={close}>
          {(closeSheet) => <MenuContent {...props} close={closeSheet} />}
        </Sheet>
      </>
    );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        side="right"
        align="end"
        sideOffset={10}
        collisionPadding={12}
        aria-label="Your account"
        className="w-68 origin-(--radix-popover-content-transform-origin) rounded-xl p-2 shadow-xl transition-[opacity,scale] duration-150 ease-out motion-reduce:transition-none starting:scale-95 starting:opacity-0"
      >
        <MenuContent {...props} close={close} />
      </PopoverContent>
    </Popover>
  );
}
