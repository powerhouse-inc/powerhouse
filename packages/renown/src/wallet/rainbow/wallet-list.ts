// What the wallet picker shows, as pure functions over wagmi's connectors and
// the page, so it is testable without a DOM.

/** The connector fields the picker reads (a wagmi `Connector` has them). */
export interface ConnectorLike {
  id: string;
  name: string;
  type: string;
  icon?: string;
}

export interface WalletOption {
  /** The connector id: a wallet's EIP-6963 rdns, `injected` or `safe`. */
  id: string;
  name: string;
  icon?: string;
}

export interface WalletEnvironment {
  /** The page runs in an iframe, as a Safe App does. */
  inIframe: boolean;
  /** The page has a wallet provider (`window.ethereum`). */
  hasInjectedProvider: boolean;
}

/**
 * The wallets to offer: every wallet that announced itself (EIP-6963), else a
 * page-injected wallet that did not, and Safe inside an iframe.
 */
export function walletOptions(
  connectors: readonly ConnectorLike[],
  env: WalletEnvironment,
): WalletOption[] {
  const options: WalletOption[] = [];
  const seen = new Set<string>();
  const add = (option: WalletOption) => {
    if (seen.has(option.id)) return;
    seen.add(option.id);
    options.push(option);
  };

  for (const connector of connectors) {
    if (connector.type === "injected" && connector.id !== "injected") {
      add({
        id: connector.id,
        name: connector.name,
        ...(connector.icon ? { icon: connector.icon } : {}),
      });
    }
  }
  if (options.length === 0 && env.hasInjectedProvider) {
    if (connectors.some((connector) => connector.id === "injected")) {
      add({ id: "injected", name: "Browser wallet" });
    }
  }
  if (env.inIframe && connectors.some((connector) => connector.id === "safe")) {
    add({ id: "safe", name: "Safe" });
  }
  return options;
}

/** A phone or tablet, where wallets live in apps rather than extensions. */
export function isPhone(userAgent: string, maxTouchPoints: number): boolean {
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(userAgent)) return true;
  // iPadOS reports a Mac; only the touch screen tells them apart.
  return /Macintosh/.test(userAgent) && maxTouchPoints > 1;
}

export interface WalletAppLink {
  name: string;
  url: string;
}

/**
 * Links that open `pageUrl` in a wallet app's own browser, where its wallet is
 * injected into the page. Plain links: no wallet SDK is involved.
 */
export function walletAppLinks(pageUrl: string): WalletAppLink[] {
  const withoutScheme = pageUrl.replace(/^https?:\/\//, "");
  const encoded = encodeURIComponent(pageUrl);
  return [
    {
      name: "MetaMask",
      url: `https://metamask.app.link/dapp/${withoutScheme}`,
    },
    {
      name: "Coinbase Wallet",
      url: `https://go.cb-w.com/dapp?cb_url=${encoded}`,
    },
    {
      name: "Trust Wallet",
      url: `https://link.trustwallet.com/open_url?coin_id=60&url=${encoded}`,
    },
  ];
}

/**
 * The chain to connect on: the wallet's own when Renown accepts it, else the
 * first configured one (the wallet is asked to switch). As RainbowKit did, so
 * a wallet on another network can still sign in.
 */
export function targetChainId(
  walletChainId: number | undefined,
  chainIds: readonly number[],
): number {
  return walletChainId !== undefined && chainIds.includes(walletChainId)
    ? walletChainId
    : chainIds[0];
}
