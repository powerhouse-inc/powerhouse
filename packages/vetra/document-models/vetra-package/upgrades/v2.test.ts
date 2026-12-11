import { describe, expect, it } from "vitest";
import { VetraPackage as VetraPackageV1 } from "../v1/module.js";
import { VetraPackage as VetraPackageV2 } from "../v2/module.js";
import { vetraPackageUpgradeManifest } from "./upgrade-manifest.js";
import { v2 } from "./v2.js";

describe("vetra-package v1 to v2", () => {
  it("declares both versions, v2 the latest, and the v2 upgrade", () => {
    expect(vetraPackageUpgradeManifest.supportedVersions).toEqual([1, 2]);
    expect(vetraPackageUpgradeManifest.latestVersion).toBe(2);
    expect(vetraPackageUpgradeManifest.upgrades.v2).toBe(v2);
    expect(VetraPackageV1.version).toBe(1);
    expect(VetraPackageV2.version).toBe(2);
  });

  it("gives an upgraded v1 document appDid null and keeps what it held", () => {
    const v1Doc = VetraPackageV1.reducer(
      VetraPackageV1.utils.createDocument(),
      VetraPackageV1.actions.setPackageName({ name: "pizza-plaza" }),
    );
    expect(v1Doc.state.global).not.toHaveProperty("appDid");

    const upgraded = v2.upgradeReducer(v1Doc, {
      type: "UPGRADE_DOCUMENT",
    } as never) as typeof v1Doc & {
      state: { global: { appDid: string | null; name: string | null } };
      initialState: { global: { appDid: string | null } };
    };

    expect(upgraded.state.global.appDid).toBeNull();
    expect(upgraded.initialState.global.appDid).toBeNull();
    expect(upgraded.state.global.name).toBe("pizza-plaza");
    expect(upgraded.operations.global).toHaveLength(1);
  });

  it("lets an upgraded document take its appDid once", () => {
    const v1Doc = VetraPackageV1.utils.createDocument();
    const upgraded = v2.upgradeReducer(v1Doc, {
      type: "UPGRADE_DOCUMENT",
    } as never);
    const set = VetraPackageV2.reducer(
      upgraded as never,
      VetraPackageV2.actions.setAppDid({ appDid: "did:key:zFounding" }),
    );
    expect(set.state.global.appDid).toBe("did:key:zFounding");
    const again = VetraPackageV2.reducer(
      set,
      VetraPackageV2.actions.setAppDid({ appDid: "did:key:zOther" }),
    );
    expect(again.state.global.appDid).toBe("did:key:zFounding");
    expect(again.operations.global[1]?.error).toContain("already set");
  });

  it("refuses an empty appDid, so a blank never counts as set", () => {
    const v1Doc = VetraPackageV1.utils.createDocument();
    const upgraded = v2.upgradeReducer(v1Doc, {
      type: "UPGRADE_DOCUMENT",
    } as never);
    const blank = VetraPackageV2.reducer(
      upgraded as never,
      VetraPackageV2.actions.setAppDid({ appDid: "  " }),
    );
    expect(blank.state.global.appDid).toBeNull();
    expect(blank.operations.global[0]?.error).toContain("must not be empty");
    const set = VetraPackageV2.reducer(
      blank,
      VetraPackageV2.actions.setAppDid({ appDid: "did:key:zFounding" }),
    );
    expect(set.state.global.appDid).toBe("did:key:zFounding");
  });
});
