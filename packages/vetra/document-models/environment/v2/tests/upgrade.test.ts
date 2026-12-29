import { describe, expect, it } from "vitest";
import {
  EnvironmentV1,
  EnvironmentV2,
  environmentUpgradeManifest,
} from "../../index.js";
import { upgradeEnvironmentToV2 } from "../../upgrades/v2.js";
import { OWNER, T } from "./helpers.js";

const v1 = EnvironmentV1.actions;

/** A version 1 document after the actions. */
function oldDocument(...steps: Parameters<typeof EnvironmentV1.reducer>[1][]) {
  return steps.reduce(
    (d, a) => EnvironmentV1.reducer(d, a),
    EnvironmentV1.utils.createDocument(),
  );
}

const oldCreate = v1.create({
  name: "demo",
  subdomain: "demo",
  owner: OWNER,
  package: "@acme/demo",
  host: "cli",
  followKind: "TAG",
  followValue: "latest",
  size: "SMALL",
  dedicatedDatabase: false,
  at: T,
});

function upgrade(before: ReturnType<typeof oldDocument>) {
  return upgradeEnvironmentToV2.upgradeReducer(
    before as never,
    {} as never,
  ) as unknown as ReturnType<typeof EnvironmentV2.utils.createDocument>;
}

describe("Environment: version 1 to 2", () => {
  it("is in the manifest as the upgrade into version 2", () => {
    expect(environmentUpgradeManifest.supportedVersions).toEqual([1, 2]);
    expect(environmentUpgradeManifest.latestVersion).toBe(2);
    expect(environmentUpgradeManifest.upgrades.v2).toMatchObject({
      toVersion: 2,
      description: upgradeEnvironmentToV2.description,
    });
  });

  it("the upgrade from v1 gives no verdicts and admits a created environment", () => {
    const before = oldDocument(oldCreate);
    const after = upgrade(before);
    expect(after.state.global).toStrictEqual({
      ...before.state.global,
      verdicts: [],
      admitted: true,
    });
    expect(after.initialState.global).toStrictEqual({
      ...before.initialState.global,
      verdicts: [],
      admitted: false,
    });

    const bare = upgrade(oldDocument());
    expect(bare.state.global).toMatchObject({ verdicts: [], admitted: false });
  });

  it("an upgraded created environment keeps its address", () => {
    const fresh = EnvironmentV2.utils.createDocument();
    const document = {
      ...fresh,
      state: upgrade(oldDocument(oldCreate)).state,
    } as typeof fresh;
    const d = EnvironmentV2.reducer(
      document,
      EnvironmentV2.actions.setAddress({ name: "other", subdomain: "other" }),
    );
    expect(d.operations.global.at(-1)?.errorName).toBe("AlreadyAdmitted");
  });

  it("leaves a document without a global state as it is", () => {
    const bare = { state: { auth: {} }, initialState: { auth: {} } };
    expect(
      upgradeEnvironmentToV2.upgradeReducer(bare as never, {} as never),
    ).toMatchObject(bare);
  });
});
