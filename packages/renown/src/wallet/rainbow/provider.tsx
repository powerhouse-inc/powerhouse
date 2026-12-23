import type { QueryClient } from "@tanstack/react-query";
import { QueryClientProvider } from "@tanstack/react-query";
import type { ComponentType, ReactNode } from "react";
import { WagmiProvider, type Config } from "wagmi";
import type { WalletTheme } from "../types.js";
import { WalletPicker } from "./picker.js";
import type { PickerState } from "./picker-state.js";

// Build the adapter Provider: mounts wagmi + react-query and the wallet picker,
// so useController() (called under it) can open the picker on connect().
export function createWalletProvider(options: {
  wagmiConfig: Config;
  queryClient: QueryClient;
  pickerState: PickerState;
  appName: string;
}): ComponentType<{ children: ReactNode; theme?: WalletTheme }> {
  const { wagmiConfig, queryClient, pickerState, appName } = options;

  return function WalletAdapterProvider({
    children,
    theme,
  }: {
    children: ReactNode;
    theme?: WalletTheme;
  }) {
    return (
      <WagmiProvider config={wagmiConfig}>
        <QueryClientProvider client={queryClient}>
          <WalletPicker state={pickerState} theme={theme} appName={appName} />
          {children}
        </QueryClientProvider>
      </WagmiProvider>
    );
  };
}
