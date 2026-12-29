import type { ISigner } from "@powerhousedao/shared/document-model";
import {
  ChannelScheme,
  channelFactoryTypes,
  GQL_CHANNEL_TYPE,
  POLLING_CHANNEL_TYPE,
  ReactorBuilder,
  ReactorClientBuilder,
  type FactorySpec,
  type JwtHandler,
  type SyncRefusalHandler,
} from "@powerhousedao/reactor";
import type { IRenown } from "@renown/sdk/node";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { applySwitchboardReactorDefaults } from "../src/builder-defaults.mjs";
import {
  getRenownSignerConfig,
  getRenownWorkerSignerSpec,
} from "../src/renown.js";

const USER = { address: "0xswitchboard", networkId: "eip155", chainId: 1 };

function stubRenown(user = USER): IRenown {
  const signer = {
    user,
    app: { name: "switchboard", key: "did:key:zSwitchboard" },
  } as unknown as ISigner;
  return { signer } as unknown as IRenown;
}

describe("applySwitchboardReactorDefaults", () => {
  it("gives the reactor the signer and its worker spec", () => {
    const reactorBuilder = new ReactorBuilder();
    const clientBuilder = new ReactorClientBuilder();
    const reactorWithSigner = vi.spyOn(reactorBuilder, "withSigner");
    const clientWithSigner = vi.spyOn(clientBuilder, "withSigner");
    const signer = getRenownSignerConfig(stubRenown(), ".ph/key.json");

    applySwitchboardReactorDefaults(reactorBuilder, clientBuilder, {
      includeBaseModels: false,
      signalHandlers: false,
      signer,
    });

    expect(clientWithSigner).toHaveBeenCalledWith(signer);
    expect(reactorWithSigner).toHaveBeenCalledWith(
      signer.signer,
      signer.workerSigner,
    );
    expect(reactorBuilder.hasSigner()).toBe(true);
  });

  it("composes the gql request channel beside the switchboard scheme, with the sync handlers", async () => {
    const reactorBuilder = new ReactorBuilder();
    const additional = vi.spyOn(reactorBuilder, "withAdditionalChannelFactory");
    const jwt = vi.spyOn(reactorBuilder, "withJwtHandler");
    const refusal = vi.spyOn(reactorBuilder, "withSyncRefusalHandler");
    const syncJwtHandler: JwtHandler = () => Promise.resolve("token");
    const syncRefusalHandler: SyncRefusalHandler = () => undefined;

    applySwitchboardReactorDefaults(
      reactorBuilder,
      new ReactorClientBuilder(),
      {
        includeBaseModels: false,
        signalHandlers: false,
        syncJwtHandler,
        syncRefusalHandler,
      },
    );

    expect(jwt).toHaveBeenCalledWith(syncJwtHandler);
    expect(refusal).toHaveBeenCalledWith(syncRefusalHandler);
    expect(additional).toHaveBeenCalledTimes(1);
    const [type, factory] = additional.mock.calls[0]!;
    expect(type).toBe(GQL_CHANNEL_TYPE);
    const module = await reactorBuilder.buildModule();
    try {
      expect(channelFactoryTypes(module.syncModule!.channelFactory)).toEqual([
        POLLING_CHANNEL_TYPE,
        GQL_CHANNEL_TYPE,
      ]);
      expect(typeof factory).toBe("function");
    } finally {
      await module.syncModule?.syncManager.shutdown().completed;
      await module.reactor.kill().completed;
    }
  });

  it("composes nothing for a caller that configures sync itself", () => {
    for (const channelScheme of [false, ChannelScheme.CONNECT] as const) {
      const reactorBuilder = new ReactorBuilder();
      const additional = vi.spyOn(
        reactorBuilder,
        "withAdditionalChannelFactory",
      );

      applySwitchboardReactorDefaults(
        reactorBuilder,
        new ReactorClientBuilder(),
        { includeBaseModels: false, signalHandlers: false, channelScheme },
      );

      expect(additional).not.toHaveBeenCalled();
    }
  });
});

describe("getRenownWorkerSignerSpec", () => {
  it("points workers at createNodeRenownSigner over the stored key", () => {
    const spec: FactorySpec = getRenownWorkerSignerSpec(
      stubRenown(),
      ".ph/key.json",
    );

    expect(spec.module.exportName).toBe("createNodeRenownSigner");
    const filePath = "filePath" in spec.module ? spec.module.filePath : "";
    expect(existsSync(filePath)).toBe(true);
    expect(spec.initArgs).toEqual({
      appName: "switchboard",
      keypairPath: resolve(".ph/key.json"),
      did: "did:key:zSwitchboard",
      user: USER,
    });
  });

  it("leaves the user out when none is logged in", () => {
    const renown = stubRenown();
    (renown.signer as { user?: unknown }).user = undefined;

    const spec = getRenownWorkerSignerSpec(renown);

    expect(spec.initArgs).toEqual({
      appName: "switchboard",
      keypairPath: resolve(".ph/.keypair.json"),
      did: "did:key:zSwitchboard",
    });
  });
});
