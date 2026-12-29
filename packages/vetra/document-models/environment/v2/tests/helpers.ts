import { EnvironmentV2 } from "../../index.js";

const { reducer, utils } = EnvironmentV2;

export const { actions } = EnvironmentV2;
export type EnvironmentDocument = ReturnType<typeof utils.createDocument>;
type EnvironmentAction = Parameters<typeof reducer>[1];

export const OWNER = "0x00000000000000000000000000000000000000a1";
export const T = "2026-11-18T10:00:00.000Z";
export const T2 = "2026-11-18T10:05:00.000Z";

/** Applies the actions, in order, to a new Environment document. */
export function run(...steps: EnvironmentAction[]): EnvironmentDocument {
  return steps.reduce((d, a) => reducer(d, a), utils.createDocument());
}

/** The error the last operation recorded, or "" when it was applied. */
export function lastError(d: EnvironmentDocument): string {
  return d.operations.global.at(-1)?.error ?? "";
}

/** The class name of the error the last operation recorded, or "" when it was applied. */
export function lastErrorName(d: EnvironmentDocument): string {
  return d.operations.global.at(-1)?.errorName ?? "";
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

const JUDGE: Parameters<typeof actions.judge>[0] = {
  operationId: "op-create",
  accepted: true,
  admits: false,
  reason: null,
  at: T,
};

/** A `judge` action, with some of its input replaced. */
export const judge = (o: Partial<typeof JUDGE> = {}) =>
  actions.judge({ ...JUDGE, ...o });
