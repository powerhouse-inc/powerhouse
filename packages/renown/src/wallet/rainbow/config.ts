import { createConfig, http, type Config } from "wagmi";
import { mainnet } from "wagmi/chains";
import { injected, safe } from "wagmi/connectors";
import { DEFAULT_RENOWN_CHAIN_ID } from "../../constants.js";
import type { PHRenownChain, PHRenownRainbowAdapterConfig } from "./meta.js";

// Matches DEFAULT_RENOWN_CHAIN_ID: the issuer DID embeds the chain the wallet
// signs on, so offering others would let one wallet mint several identities.
const DEFAULT_CHAINS: readonly [PHRenownChain, ...PHRenownChain[]] = [mainnet];

// Keyed by id rather than by chain, which would import them. A chain that is not
// listed falls back to the RPC in its own definition.
const INFURA_SUBDOMAINS: Record<number, string> = {
  1: "mainnet",
  11155111: "sepolia",
  137: "polygon-mainnet",
  10: "optimism-mainnet",
  42161: "arbitrum-mainnet",
  8453: "base-mainnet",
};

/**
 * The wagmi config for browser wallets: every wallet that announces itself in
 * the page (EIP-6963: MetaMask, Frame, Rabby, a wallet app's own browser...),
 * a page-injected wallet when none announces itself, and Safe when Connect
 * runs as a Safe App. No WalletConnect and no MetaMask SDK: their licences do not allow
 * shipping them with Connect.
 */
export function buildWagmiConfig(config: PHRenownRainbowAdapterConfig): Config {
  const {
    walletConnectProjectId,
    infuraProjectId,
    chains = DEFAULT_CHAINS,
    ssr,
  } = config;

  // renown.signIn() rejects a session from any other chain, so say so here
  // rather than at the end of a login the user cannot complete.
  if (!chains.some((chain) => chain.id === Number(DEFAULT_RENOWN_CHAIN_ID))) {
    console.warn(
      `renown wallet adapter: none of the configured chains is ${DEFAULT_RENOWN_CHAIN_ID}, the chain credentials are issued on — sign-in will be rejected unless the Renown chain id is configured to match.`,
    );
  }

  if (walletConnectProjectId) {
    console.warn(
      "renown wallet adapter: walletConnectProjectId is no longer used. WalletConnect is not part of Connect, whose licence it does not allow; browser wallets, wallet apps' own browsers and Safe Apps sign in without it.",
    );
  }

  const infuraUrl = (chainId: number) => {
    const subdomain = INFURA_SUBDOMAINS[chainId];
    return infuraProjectId && subdomain
      ? `https://${subdomain}.infura.io/v3/${infuraProjectId}`
      : undefined;
  };

  return createConfig({
    // Any wagmi/chains export satisfies PHRenownChain; wagmi wants its own type.
    chains: chains as unknown as Parameters<typeof createConfig>[0]["chains"],
    connectors: [injected(), safe()],
    multiInjectedProviderDiscovery: true,
    // On SSR hosts wagmi's Hydrate defers reconnect to an effect.
    ssr,
    transports: Object.fromEntries(
      chains.map((chain) => [chain.id, http(infuraUrl(chain.id))]),
    ),
  });
}
