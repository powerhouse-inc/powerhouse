import { describe, expect, it } from "vitest";
import {
  WALLETCONNECT_STUB_MODULES,
  walletConnectStubPlugin,
} from "./walletconnect-stub.js";

type Hook = (this: unknown, ...args: unknown[]) => unknown;

function hooks() {
  const plugin = walletConnectStubPlugin();
  const resolveId = plugin.resolveId as Hook;
  const load = plugin.load as Hook;
  return {
    resolve: (source: string, importer?: string) =>
      resolveId.call({}, source, importer, {}) as string | null | undefined,
    load: (id: string) => load.call({}, id) as string | null | undefined,
  };
}

const PRIVY_IMPORTER =
  "/repo/node_modules/.pnpm/@privy-io+react-auth@3.35.0/node_modules/@privy-io/react-auth/dist/esm/toViemAccount-BR_5iKjn.mjs";
const PACKAGE_IMPORTER = "/repo/editors/payments/wallet.ts";

describe("walletConnectStubPlugin", () => {
  it.each(WALLETCONNECT_STUB_MODULES)(
    "stubs %s when Privy imports it",
    (source) => {
      const { resolve } = hooks();
      expect(resolve(source, PRIVY_IMPORTER)).toMatch(/^\0/);
    },
  );

  it("leaves WalletConnect alone for any other importer", () => {
    const { resolve } = hooks();
    expect(
      resolve("@walletconnect/ethereum-provider", PACKAGE_IMPORTER),
    ).toBeFalsy();
  });

  it("leaves other modules Privy imports alone", () => {
    const { resolve } = hooks();
    expect(resolve("viem", PRIVY_IMPORTER)).toBeFalsy();
  });

  it("serves a stub whose providers refuse to connect, naming why", async () => {
    const { resolve, load } = hooks();
    const id = resolve("@walletconnect/ethereum-provider", PRIVY_IMPORTER)!;
    const source = load(id)!;
    const module = (await import(
      `data:text/javascript,${encodeURIComponent(source)}`
    )) as {
      EthereumProvider: { init(options: unknown): Promise<unknown> };
      UniversalProvider: { init(options: unknown): Promise<unknown> };
      OPTIONAL_METHODS: unknown[];
      OPTIONAL_EVENTS: unknown[];
    };
    expect(module.OPTIONAL_METHODS).toEqual([]);
    expect(module.OPTIONAL_EVENTS).toEqual([]);
    await expect(module.EthereumProvider.init({})).rejects.toThrow(
      "WalletConnect is not part of this Connect build",
    );
    await expect(module.UniversalProvider.init({})).rejects.toThrow(
      "WalletConnect is not part of this Connect build",
    );
  });

  it("loads nothing for ids it did not resolve", () => {
    const { load } = hooks();
    expect(load("/repo/src/main.ts")).toBeFalsy();
  });
});
