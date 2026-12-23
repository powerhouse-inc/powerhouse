import type { Plugin } from "vite";

/**
 * The WalletConnect modules Privy imports. Since 2.21.9 they, and the Reown
 * AppKit they load, are under the WalletConnect / Reown Community License,
 * which is not an open-source licence, so Connect must not ship them.
 */
export const WALLETCONNECT_STUB_MODULES = [
  "@walletconnect/ethereum-provider",
  "@walletconnect/universal-provider",
] as const;

const STUBBED = new Set<string>(WALLETCONNECT_STUB_MODULES);
const PREFIX = "\0ph-walletconnect-stub:";
const PRIVY = /[\\/]@privy-io[\\/]/;

// Connect configures Privy with external wallets and WalletConnect off, so
// Privy never calls these; the stub only has to satisfy its imports.
const STUB = `
const refuse = () =>
  Promise.reject(
    new Error(
      "WalletConnect is not part of this Connect build: its licence does not allow shipping it with Connect.",
    ),
  );
export class EthereumProvider {
  static init = refuse;
}
export class UniversalProvider {
  static init = refuse;
}
export const OPTIONAL_METHODS = [];
export const OPTIONAL_EVENTS = [];
export default UniversalProvider;
`;

/**
 * Replaces the WalletConnect modules with a stub where Privy imports them, so
 * Privy's email sign-in ships without WalletConnect. Any other importer (a
 * project's own package) keeps the real module.
 */
export function walletConnectStubPlugin(): Plugin {
  return {
    name: "ph-walletconnect-stub",
    enforce: "pre",
    resolveId(source, importer) {
      if (!STUBBED.has(source) || !importer || !PRIVY.test(importer)) {
        return null;
      }
      return PREFIX + source;
    },
    load(id) {
      return id.startsWith(PREFIX) ? STUB : null;
    },
  };
}
