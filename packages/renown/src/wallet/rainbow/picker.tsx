import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import { useConnect, useConnectors } from "wagmi";
import { normalizeWalletTheme, type WalletTheme } from "../types.js";
import type { PickerState } from "./picker-state.js";
import {
  isPhone,
  walletAppLinks,
  walletOptions,
  type WalletOption,
} from "./wallet-list.js";

interface PickerProps {
  state: PickerState;
  theme?: WalletTheme;
  appName: string;
}

/**
 * The wallet picker, mounted once by the adapter Provider near the app root;
 * opens on connect(). A fixed overlay, so it needs no portal (and no react-dom).
 */
export function WalletPicker(props: PickerProps) {
  const open = useSyncExternalStore(
    props.state.subscribe,
    props.state.isOpen,
    () => false,
  );
  if (!open || typeof window === "undefined") return null;
  return <PickerDialog {...props} />;
}

const ERROR_USER_REJECTED = 4001;

function describeConnectError(error: unknown): string {
  const { name, code, shortMessage, message } = (error ?? {}) as {
    name?: string;
    code?: number;
    shortMessage?: string;
    message?: string;
  };
  if (name === "UserRejectedRequestError" || code === ERROR_USER_REJECTED) {
    return "You declined the request in your wallet.";
  }
  return shortMessage ?? message ?? "The wallet could not connect.";
}

function palette(theme: WalletTheme | undefined) {
  const { mode, accentColor, accentColorForeground } =
    normalizeWalletTheme(theme);
  const dark = mode === "dark";
  return {
    surface: dark ? "#1b1d22" : "#ffffff",
    text: dark ? "#f2f3f5" : "#16181d",
    muted: dark ? "#a1a6b0" : "#5b616e",
    line: dark ? "#30333b" : "#e3e5e8",
    hover: dark ? "#25282f" : "#f4f5f7",
    accent: accentColor ?? (dark ? "#f2f3f5" : "#16181d"),
    accentText: accentColorForeground ?? (dark ? "#16181d" : "#ffffff"),
    danger: dark ? "#ff8a80" : "#c62828",
  };
}

function PickerDialog({ state, theme, appName }: PickerProps) {
  const connectors = useConnectors();
  const { connectAsync } = useConnect();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const firstButton = useRef<HTMLElement | null>(null);
  const colors = palette(theme);

  const options = walletOptions(connectors, {
    inIframe: window.self !== window.top,
    hasInjectedProvider:
      (window as { ethereum?: unknown }).ethereum !== undefined,
  });
  const phone = isPhone(navigator.userAgent, navigator.maxTouchPoints || 0);

  useEffect(() => {
    firstButton.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") state.cancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state]);

  async function choose(option: WalletOption) {
    const connector = connectors.find((c) => c.id === option.id);
    if (!connector) return;
    setPending(option.id);
    setError(null);
    try {
      // The controller sees the account and closes the picker.
      await connectAsync({ connector });
    } catch (connectError) {
      setError(describeConnectError(connectError));
    } finally {
      setPending(null);
    }
  }

  const row: CSSProperties = {
    display: "flex",
    alignItems: "center",
    gap: 12,
    width: "100%",
    padding: "10px 12px",
    border: `1px solid ${colors.line}`,
    borderRadius: 12,
    background: colors.surface,
    color: colors.text,
    font: "inherit",
    fontSize: 15,
    textAlign: "left",
    textDecoration: "none",
    cursor: "pointer",
    boxSizing: "border-box",
  };

  return (
    <div
      onClick={() => state.cancel()}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 2147483000,
        display: "flex",
        alignItems: phone ? "flex-end" : "center",
        justifyContent: "center",
        background: "rgba(10, 12, 16, 0.5)",
        padding: phone ? 0 : 16,
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="renown-wallet-picker-title"
        onClick={(event) => event.stopPropagation()}
        style={{
          width: phone ? "100%" : "min(380px, 100%)",
          boxSizing: "border-box",
          padding: "20px 20px max(20px, env(safe-area-inset-bottom))",
          borderRadius: phone ? "16px 16px 0 0" : 16,
          background: colors.surface,
          color: colors.text,
          boxShadow: "0 20px 50px rgba(0, 0, 0, 0.25)",
          fontFamily:
            "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: 12,
            marginBottom: 16,
          }}
        >
          <div>
            <h2
              id="renown-wallet-picker-title"
              style={{ margin: 0, fontSize: 17, fontWeight: 600 }}
            >
              Connect a wallet
            </h2>
            <p style={{ margin: "4px 0 0", fontSize: 13, color: colors.muted }}>
              to sign in to {appName}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={() => state.cancel()}
            style={{
              border: "none",
              background: "transparent",
              color: colors.muted,
              fontSize: 22,
              lineHeight: 1,
              cursor: "pointer",
              padding: 4,
            }}
          >
            ×
          </button>
        </div>

        {options.length > 0 ? (
          <div style={{ display: "grid", gap: 8 }}>
            {options.map((option, index) => (
              <button
                key={option.id}
                type="button"
                ref={
                  index === 0
                    ? (node) => {
                        firstButton.current = node;
                      }
                    : null
                }
                disabled={pending !== null}
                onClick={() => void choose(option)}
                style={{
                  ...row,
                  opacity: pending && pending !== option.id ? 0.5 : 1,
                }}
              >
                <WalletIcon option={option} colors={colors} />
                <span style={{ flex: 1 }}>{option.name}</span>
                {pending === option.id ? (
                  <span style={{ fontSize: 13, color: colors.muted }}>
                    Check your wallet
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        ) : phone ? (
          <div style={{ display: "grid", gap: 8 }}>
            <p style={{ margin: "0 0 4px", fontSize: 14, color: colors.muted }}>
              Open this page in your wallet app to sign in with it.
            </p>
            {walletAppLinks(window.location.href).map((link, index) => (
              <a
                key={link.name}
                href={link.url}
                ref={
                  index === 0
                    ? (node) => {
                        firstButton.current = node;
                      }
                    : null
                }
                style={row}
              >
                <span style={{ flex: 1 }}>Open in {link.name}</span>
              </a>
            ))}
          </div>
        ) : (
          <p
            style={{
              margin: 0,
              fontSize: 14,
              lineHeight: 1.5,
              color: colors.muted,
            }}
          >
            No wallet found in this browser. Install a wallet extension such as{" "}
            <a
              href="https://metamask.io/download/"
              style={{ color: colors.text }}
            >
              MetaMask
            </a>{" "}
            or{" "}
            <a href="https://frame.sh/" style={{ color: colors.text }}>
              Frame
            </a>
            , then reload this page.
          </p>
        )}

        {error ? (
          <p
            role="alert"
            style={{ margin: "12px 0 0", fontSize: 13, color: colors.danger }}
          >
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function WalletIcon({
  option,
  colors,
}: {
  option: WalletOption;
  colors: ReturnType<typeof palette>;
}) {
  const size = 28;
  if (option.icon) {
    return (
      <img
        src={option.icon}
        alt=""
        width={size}
        height={size}
        style={{ borderRadius: 8, flex: "none" }}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        borderRadius: 8,
        flex: "none",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        background: colors.accent,
        color: colors.accentText,
        fontSize: 13,
        fontWeight: 600,
      }}
    >
      {option.name.slice(0, 1)}
    </span>
  );
}
