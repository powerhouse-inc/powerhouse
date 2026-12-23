import { describe, expect, it } from "vitest";
import {
  isPhone,
  targetChainId,
  walletAppLinks,
  walletOptions,
} from "../../src/wallet/rainbow/wallet-list.js";

const METAMASK = {
  id: "io.metamask",
  name: "MetaMask",
  type: "injected",
  icon: "data:image/svg+xml;base64,bW0=",
};
const FRAME = {
  id: "sh.frame",
  name: "Frame",
  type: "injected",
  icon: "data:image/svg+xml;base64,ZnI=",
};
const GENERIC = { id: "injected", name: "Injected", type: "injected" };
const SAFE = { id: "safe", name: "Safe", type: "safe" };

const DESKTOP = { inIframe: false, hasInjectedProvider: true };

describe("walletOptions", () => {
  it("lists each wallet that announced itself, with its name and icon", () => {
    expect(walletOptions([GENERIC, SAFE, METAMASK, FRAME], DESKTOP)).toEqual([
      { id: "io.metamask", name: "MetaMask", icon: METAMASK.icon },
      { id: "sh.frame", name: "Frame", icon: FRAME.icon },
    ]);
  });

  it("offers an unannounced injected wallet as a browser wallet", () => {
    expect(walletOptions([GENERIC, SAFE], DESKTOP)).toEqual([
      { id: "injected", name: "Browser wallet" },
    ]);
  });

  it("offers no browser wallet when the page has none", () => {
    expect(
      walletOptions([GENERIC, SAFE], {
        inIframe: false,
        hasInjectedProvider: false,
      }),
    ).toEqual([]);
  });

  it("offers Safe inside an iframe (a Safe App), after the browser wallets", () => {
    expect(
      walletOptions([GENERIC, SAFE, METAMASK], {
        inIframe: true,
        hasInjectedProvider: true,
      }).map((option) => option.id),
    ).toEqual(["io.metamask", "safe"]);
  });

  it("lists a wallet announced twice once", () => {
    expect(
      walletOptions([METAMASK, { ...METAMASK }], DESKTOP).map(
        (option) => option.id,
      ),
    ).toEqual(["io.metamask"]);
  });
});

describe("isPhone", () => {
  it.each([
    [
      "iPhone",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148",
      5,
      true,
    ],
    [
      "Android",
      "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36",
      5,
      true,
    ],
    [
      "an iPad, which reports a Mac",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15",
      5,
      true,
    ],
    [
      "a Mac",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15",
      0,
      false,
    ],
    [
      "desktop Linux",
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
      0,
      false,
    ],
  ])("%s", (_name, userAgent, touchPoints, expected) => {
    expect(isPhone(userAgent, touchPoints)).toBe(expected);
  });
});

describe("walletAppLinks", () => {
  const page = "https://connect.example.com/d/drive-1?view=list#top";

  it("opens the page in each wallet app's own browser", () => {
    expect(walletAppLinks(page)).toEqual([
      {
        name: "MetaMask",
        url: "https://metamask.app.link/dapp/connect.example.com/d/drive-1?view=list#top",
      },
      {
        name: "Coinbase Wallet",
        url: `https://go.cb-w.com/dapp?cb_url=${encodeURIComponent(page)}`,
      },
      {
        name: "Trust Wallet",
        url: `https://link.trustwallet.com/open_url?coin_id=60&url=${encodeURIComponent(page)}`,
      },
    ]);
  });
});

describe("targetChainId", () => {
  it("keeps the wallet's chain when it is configured", () => {
    expect(targetChainId(8453, [1, 8453])).toBe(8453);
  });

  it("asks for the first configured chain otherwise", () => {
    expect(targetChainId(8453, [1])).toBe(1);
  });

  it("asks for the first configured chain when the wallet's is unknown", () => {
    expect(targetChainId(undefined, [11155111, 1])).toBe(11155111);
  });
});
