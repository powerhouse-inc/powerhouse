import type { WalletAdapterDescriptor } from "../types.js";
import {
  rainbowAdapterMeta,
  type PHRenownRainbowAdapterConfig,
} from "./meta.js";

/** Browser-wallet adapter on wagmi for `RenownWalletProvider`: every wallet that announces itself in the page (EIP-6963: MetaMask, Frame, Rabby, a wallet app's own browser) and Safe Apps, through Renown's own wallet picker; on a phone with no wallet in the browser it offers links that open the page in a wallet app. No WalletConnect or MetaMask SDK. The `rainbow` name is kept from when it used RainbowKit. Importing this module loads no wallet library — `wagmi` and `@tanstack/react-query` are fetched by `load()` on the first login click — but it does make them build-time requirements, so install them alongside this import. Pass `ssr: true` on server-rendered hosts. */
export function rainbowAdapter(
  config: PHRenownRainbowAdapterConfig,
): WalletAdapterDescriptor {
  return {
    meta: rainbowAdapterMeta,
    load: () =>
      import("./factory.js").then((m) => m.createRainbowAdapter(config)),
  };
}

export { RAINBOW_METHODS, rainbowAdapterMeta } from "./meta.js";
export type { PHRenownChain, PHRenownRainbowAdapterConfig } from "./meta.js";
