import { defineConfig } from "tsdown";
import { dtsExportList } from "../../tsdown.dts.mjs";

export default defineConfig({
  entry: [
    "src/index.ts",
    "src/node.ts",
    "src/crypto.ts",
    "src/trust.ts",
    "src/wallet/index.ts",
    "src/wallet/rainbow/index.ts",
    "src/wallet/rainbow/factory.ts",
    "src/wallet/privy/index.ts",
    "src/wallet/privy/factory.ts",
    "src/wallet/mock/index.ts",
    "src/wallet/mock/factory.ts",
  ],
  outDir: "dist",
  platform: "neutral",
  clean: true,
  dts: { generator: "tsgo" },
  plugins: [dtsExportList()],
  sourcemap: true,
  deps: {
    // Keep the optional wallet-lib peer deps external so they only load when a
    // consumer imports the adapter subexport (the lazy mechanism).
    neverBundle: [
      /^node:/,
      "react",
      "wagmi",
      // Its subpaths too (wagmi/actions, /chains, /connectors).
      /^wagmi\//,
      "react-dom",
      "@tanstack/react-query",
      "@privy-io/react-auth",
    ],
  },
});
