import { defineConfig } from "tsdown";
import { dtsExportList } from "../../tsdown.dts.mjs";

export default defineConfig({
  entry: [
    "src/index.ts",
    "src/node.ts",
    // Node: the signing side of the person's identities.
    "src/identity.ts",
    // Node: credentials for a page that signs in by link (F3d).
    "src/local-sign-in.ts",
    // Node: a door test's caller, with its pseudonym, record and bearer.
    "src/testing.ts",
    "src/crypto.ts",
    // Browser and node: which host a bearer names (F3g), for light clients.
    "src/bearer-audience.ts",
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
  dts: { generator: "tsgo", tsconfig: "tsconfig.dts.json" },
  plugins: [dtsExportList()],
  sourcemap: true,
  deps: {
    // Keep the optional wallet-lib peer deps external so they only load when a
    // consumer imports the adapter subexport (the lazy mechanism).
    neverBundle: [
      /^node:/,
      "react",
      "wagmi",
      // Regex so subpaths stay external too (e.g. the "/styles.css" import the
      // rainbow adapter pulls in — the host bundler resolves it lazily).
      /^@rainbow-me\/rainbowkit(\/.*)?$/,
      "@tanstack/react-query",
      "@privy-io/react-auth",
    ],
  },
});
