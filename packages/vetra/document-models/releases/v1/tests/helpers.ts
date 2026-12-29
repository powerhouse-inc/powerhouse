import { ReleasesV1 } from "../../index.js";

const { reducer, utils } = ReleasesV1;

export const { actions } = ReleasesV1;
export type ReleasesDocument = ReturnType<typeof utils.createDocument>;
type ReleasesAction = Parameters<typeof reducer>[1];

export const PACKAGE = "@acme/demo";
export const T1 = "2026-12-01T10:00:00.000Z";
export const T2 = "2026-12-02T10:00:00.000Z";
export const T3 = "2026-12-03T10:00:00.000Z";
export const SHA = "ace476f0000000000000000000000000000000aa";
export const DIGEST1 = `sha256:${"1".repeat(64)}`;
export const DIGEST2 = `sha256:${"2".repeat(64)}`;
export const SHA256A = "a".repeat(64);
export const SHA256B = "b".repeat(64);

/** Applies the actions, in order, to a new Releases document. */
export function run(...steps: ReleasesAction[]): ReleasesDocument {
  return steps.reduce((d, a) => reducer(d, a), utils.createDocument());
}

/** The class name of the error the last operation recorded, or "" when it was applied. */
export function lastError(d: ReleasesDocument): string {
  return d.operations.global.at(-1)?.errorName ?? "";
}

export const record = (
  o: Partial<Parameters<typeof actions.recordVersion>[0]> = {},
) =>
  actions.recordVersion({
    package: PACKAGE,
    version: "1.0.0",
    publishedAt: T1,
    commit: null,
    ...o,
  });

export const image = (
  o: Partial<Parameters<typeof actions.addImage>[0]> = {},
) =>
  actions.addImage({
    version: "1.0.0",
    repository: "cr.labs.example/acme-demo/cli",
    tag: "1.0.0",
    digest: DIGEST1,
    sizeBytes: 1234,
    pushedAt: T1,
    ...o,
  });

export const installer = (
  o: Partial<Parameters<typeof actions.addInstaller>[0]> = {},
) =>
  actions.addInstaller({
    version: "1.0.0",
    name: "demo-1.0.0-linux-x64.AppImage",
    os: "linux",
    arch: "x64",
    kind: "appimage",
    sizeBytes: 5000,
    sha256: SHA256A,
    uploadedAt: T1,
    updater: false,
    ...o,
  });
