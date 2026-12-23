import { LoginMethod, type WalletAdapterMeta } from "../types.js";

// Any `wagmi/chains` export satisfies this. Declared here so the module stays
// free of wallet-peer imports, type ones included.
export interface PHRenownChain {
  id: number;
  name: string;
}

// Config slice this adapter consumes; operators pass the same shape from
// powerhouse.config.json. No `methods`: this adapter only does wallet login.
// The adapter is named `rainbow` from when it used RainbowKit, so existing
// configs keep working; it now offers browser wallets (EIP-6963) and Safe.
export interface PHRenownRainbowAdapterConfig {
  /** @deprecated No longer used: WalletConnect is not part of Connect, whose licence it does not allow. Setting it logs a warning. */
  walletConnectProjectId?: string;
  infuraProjectId?: string;
  appName?: string;
  // From `wagmi/chains`; defaults to mainnet alone, as each one adds bundle
  // weight. A wallet on a chain outside this list must switch to sign in.
  chains?: readonly [PHRenownChain, ...PHRenownChain[]];
  // Opt-in for server-rendered hosts (e.g. Next.js) so wagmi defers its hydrate
  // reconnect to an effect instead of running it during render.
  ssr?: boolean;
}

export const RAINBOW_METHODS: LoginMethod[] = [LoginMethod.WALLET];

// Dependency-free identity (see privy/meta.ts). Injected wallets have no
// full-page OAuth redirect, so no redirect-return params.
export const rainbowAdapterMeta: WalletAdapterMeta = {
  id: "rainbow",
  redirectReturnParams: [],
  supportedMethods: RAINBOW_METHODS,
};
