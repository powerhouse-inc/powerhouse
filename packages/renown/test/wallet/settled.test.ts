import { describe, expect, it } from "vitest";
import { buildWagmiConfig } from "../../src/wallet/rainbow/config.js";
import { waitUntilSettled } from "../../src/wallet/rainbow/settled.js";

describe("waitUntilSettled", () => {
  it("answers at once when wagmi is not reconnecting", async () => {
    const config = buildWagmiConfig({});
    await expect(waitUntilSettled(config, 1000)).resolves.toBe("disconnected");
  });

  it("waits while wagmi reconnects a saved wallet", async () => {
    const config = buildWagmiConfig({});
    config.setState((state) => ({ ...state, status: "reconnecting" }));
    const settled = waitUntilSettled(config, 5000);
    setTimeout(
      () => config.setState((state) => ({ ...state, status: "disconnected" })),
      50,
    );
    await expect(settled).resolves.toBe("disconnected");
  });

  it("gives up waiting after the timeout", async () => {
    const config = buildWagmiConfig({});
    config.setState((state) => ({ ...state, status: "reconnecting" }));
    await expect(waitUntilSettled(config, 50)).resolves.toBe("reconnecting");
  });
});
