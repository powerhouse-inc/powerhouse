import { EnvironmentV1 } from "../../index.js";

const { reducer, utils } = EnvironmentV1;

export const { actions } = EnvironmentV1;
export type EnvironmentDocument = ReturnType<typeof utils.createDocument>;
type EnvironmentAction = Parameters<typeof reducer>[1];

export const OWNER = "0x00000000000000000000000000000000000000a1";
export const ALICE = "0x00000000000000000000000000000000000000b2";
export const BOB = "0x00000000000000000000000000000000000000c3";
export const T = "2026-11-18T10:00:00.000Z";
export const T2 = "2026-11-18T10:05:00.000Z";
export const IMG10 = "cr.labs.example/acme-demo/cli:1.0.0";
export const IMG11 = "cr.labs.example/acme-demo/cli:1.1.0";

/** Applies the actions, in order, to a new Environment document. */
export function run(...steps: EnvironmentAction[]): EnvironmentDocument {
  return steps.reduce((d, a) => reducer(d, a), utils.createDocument());
}

/** The error the last operation recorded, or "" when it was applied. */
export function lastError(d: EnvironmentDocument): string {
  return d.operations.global.at(-1)?.error ?? "";
}

const CREATE: Parameters<typeof actions.create>[0] = {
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
};

/** A `create` action, with some of its input replaced. */
export const create = (o: Partial<typeof CREATE> = {}) =>
  actions.create({ ...CREATE, ...o });
export const created = create();

/** The actions that leave version 1.0.0 running. */
export const running10 = [
  created,
  actions.beginRollout({
    version: "1.0.0",
    image: IMG10,
    withDump: false,
    at: T,
  }),
  actions.rolloutSucceeded({ at: T }),
];

export const SHA1 = "1a2b3c4d5e6f708192a3b4c5d6e7f80912a3b4c5";
export const SHA2 = "fedcba9876543210fedcba9876543210fedcba98";

const PREVIEW: Parameters<typeof actions.createPreview>[0] = {
  name: "invoicing-pr-42",
  subdomain: "invoicing-pr-42",
  owner: OWNER,
  package: "@acme/demo",
  host: "cli",
  tag: "pr-42-1a2b3c4",
  repository: "acme/invoicing",
  pullRequest: 42,
  branch: "feature/totals",
  commit: SHA1,
  at: T,
};

/** A `createPreview` action, with some of its input replaced. */
export const createPreview = (o: Partial<typeof PREVIEW> = {}) =>
  actions.createPreview({ ...PREVIEW, ...o });
