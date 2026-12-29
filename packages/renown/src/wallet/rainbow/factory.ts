// Renders React (WagmiProvider + the wallet picker), so RSC hosts must treat
// this as a client module even though the descriptor entry reaches it lazily.
"use client";

import { QueryClient } from "@tanstack/react-query";
import type { Config } from "wagmi";
import {
  disconnect as wagmiDisconnect,
  getAccount,
  signTypedData as wagmiSignTypedData,
  switchChain,
  watchAccount,
  type GetAccountReturnType,
} from "wagmi/actions";
import type { SignCredentialTypedData } from "../../credential.js";
import {
  LoginMethod,
  type WalletAdapterImpl,
  type WalletController,
  type WalletSession,
} from "../types.js";
import { buildWagmiConfig } from "./config.js";
import type { PHRenownRainbowAdapterConfig } from "./meta.js";
import { createPickerState } from "./picker-state.js";
import { createWalletProvider } from "./provider.js";
import { waitUntilSettled } from "./settled.js";
import { targetChainId } from "./wallet-list.js";

// How long connect() waits for wagmi to restore a saved wallet on page load.
const RECONNECT_WAIT_MS = 5000;

type ConnectedAccount = Extract<GetAccountReturnType, { status: "connected" }>;

// Wagmi actions accept the broader viem typed-data shape; buildAndSignCredential
// already strips EIP712Domain, so viem derives the domain type from `domain`.
function makeSignTypedData(
  config: Config,
  address: `0x${string}`,
): SignCredentialTypedData {
  return (args) =>
    wagmiSignTypedData(config, {
      account: address,
      domain: args.domain,
      types: args.types as Record<
        string,
        readonly { name: string; type: string }[]
      >,
      primaryType: args.primaryType,
      message: args.message,
    });
}

function toSession(config: Config, account: ConnectedAccount): WalletSession {
  return {
    address: account.address,
    chainId: account.chainId,
    signTypedData: makeSignTypedData(config, account.address),
  };
}

// Browser-wallet adapter on wagmi. connect() opens the wallet picker and
// resolves once wagmi reports a connected account.
export function createRainbowAdapter(
  config: PHRenownRainbowAdapterConfig,
): WalletAdapterImpl {
  const wagmiConfig = buildWagmiConfig(config);
  const queryClient = new QueryClient();
  const pickerState = createPickerState();
  const appName = config.appName ?? "Renown";

  const Provider = createWalletProvider({
    wagmiConfig,
    queryClient,
    pickerState,
    appName,
  });

  // Renown rejects a session on any chain it does not issue on, and wagmi
  // keeps a connection across retries, so move a wallet on another network.
  async function sessionOnConfiguredChain(
    account: ConnectedAccount,
  ): Promise<WalletSession> {
    const chainIds = wagmiConfig.chains.map((chain) => chain.id);
    if (chainIds.includes(account.chainId)) {
      return toSession(wagmiConfig, account);
    }
    await switchChain(wagmiConfig, {
      chainId: targetChainId(account.chainId, chainIds),
    });
    const switched = getAccount(wagmiConfig);
    return switched.status === "connected"
      ? toSession(wagmiConfig, switched)
      : toSession(wagmiConfig, account);
  }

  const controller: WalletController = {
    getSession() {
      const account = getAccount(wagmiConfig);
      return account.status === "connected"
        ? toSession(wagmiConfig, account)
        : undefined;
    },
    async disconnect() {
      await wagmiDisconnect(wagmiConfig);
    },
    async connect(method?: LoginMethod) {
      if (method && method !== LoginMethod.WALLET) {
        throw new Error(
          `rainbow adapter does not support login method "${method}"`,
        );
      }

      // A saved wallet may still be coming back: don't open the picker over it.
      await waitUntilSettled(wagmiConfig, RECONNECT_WAIT_MS);
      const existing = getAccount(wagmiConfig);
      if (existing.status === "connected") {
        return sessionOnConfiguredChain(existing);
      }

      return new Promise<WalletSession>((resolve, reject) => {
        const unwatch = watchAccount(wagmiConfig, {
          onChange(account) {
            if (account.status === "connected") {
              unwatch();
              pickerState.setPendingReject(null);
              pickerState.dismiss();
              resolve(toSession(wagmiConfig, account));
            }
          },
        });
        pickerState.setPendingReject((error) => {
          unwatch();
          reject(error);
        });
        pickerState.open();
      });
    },
  };

  return { Provider, useController: () => controller };
}
