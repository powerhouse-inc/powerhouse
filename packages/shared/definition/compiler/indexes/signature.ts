import { z } from "zod";
import type { JsonValue } from "../../../document-model/index.js";
import {
  immutableIndexData,
  type IndexAccess,
  type IndexHandle,
} from "./contract.js";
import type { Channel, SearchPlan } from "./relations/channels.js";
import type { PackagePlan } from "./relations/plan.js";

const textInputs = {
  text: "string",
  mode: ["terms", "phrase", "prefix"],
} as const;
const spatialInputs = {
  nearest: ["longitude", "latitude"],
  box: ["west", "south", "east", "north"],
  radius: { center: ["longitude", "latitude"], radius: "nonnegative" },
  intersection: ["longitude", "latitude"],
} as const;
const vectorInputs = ["vector", "text"] as const;

const point = z.tuple([z.literal("longitude"), z.literal("latitude")]);
const channel = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("text"),
    analyzer: z.literal("english-v1"),
    inputs: z.object({
      text: z.literal("string"),
      mode: z.tuple([
        z.literal("terms"),
        z.literal("phrase"),
        z.literal("prefix"),
      ]),
    }),
  }),
  z.object({
    kind: z.literal("spatial"),
    system: z.literal("WGS84"),
    units: z.enum(["meters", "kilometers"]),
    inputs: z.object({
      nearest: point,
      box: z.tuple([
        z.literal("west"),
        z.literal("south"),
        z.literal("east"),
        z.literal("north"),
      ]),
      radius: z.object({ center: point, radius: z.literal("nonnegative") }),
      intersection: point,
    }),
  }),
  z.object({
    kind: z.literal("vector"),
    model: z.string().min(1),
    revision: z.string().min(1),
    dimensions: z.int().positive(),
    metric: z.enum(["cosine", "euclidean", "dot"]),
    normalization: z.enum(["none", "l2"]),
    preprocessing: z.literal("identity-v1"),
    precision: z.literal("float64"),
    zero: z.literal("reject"),
    inputs: z.tuple([z.literal("vector"), z.literal("text")]),
  }),
]);
export const indexCutSchema = z.object({
  required: z.literal(true),
  kinds: z.tuple([z.literal("streams"), z.literal("snapshot")]),
});
export const indexSearchSchema = z.union([
  channel,
  z
    .object({
      kind: z.literal("hybrid"),
      channels: z.array(channel).min(2),
      ranking: z.enum(["exact", "bounded"]),
      fusion: z.literal("rrf-v1"),
      bounded: z.literal(true).optional(),
    })
    .refine(
      (value) => (value.ranking === "bounded") === (value.bounded === true),
    ),
]);

function channelSignature(plan: Channel) {
  switch (plan.kind) {
    case "text":
      return {
        kind: plan.kind,
        analyzer: plan.analyzer,
        inputs: structuredClone(textInputs),
      } as const;
    case "spatial":
      return {
        kind: plan.kind,
        system: plan.system,
        units: plan.units,
        inputs: structuredClone(spatialInputs),
      } as const;
    case "vector": {
      const { kind, model, revision, dimensions, metric, normalization } = plan;
      return {
        kind,
        model,
        revision,
        dimensions,
        metric,
        normalization,
        preprocessing: "identity-v1",
        precision: "float64",
        zero: "reject",
        inputs: structuredClone(vectorInputs),
      } as const;
    }
  }
}
function describeSearch(plan: SearchPlan) {
  if (plan.kind !== "hybrid") return channelSignature(plan);
  return {
    kind: plan.kind,
    channels: plan.channels.map(channelSignature),
    ranking: plan.ranking ?? "exact",
    fusion: plan.fusion,
    ...(plan.ranking === "bounded" && { bounded: true }),
  } as const;
}
export type IndexReadSignature = Pick<
  IndexHandle,
  "kind" | "mode" | "key" | "include" | "itemId" | "parameters" | "arms"
> & {
  readonly access?: Omit<IndexAccess, "audience">;
  readonly search?: ReturnType<typeof describeSearch>;
  readonly cut?: {
    readonly required: true;
    readonly kinds: readonly ["streams", "snapshot"];
  };
};

/** Only public inputs and results. Omit policy, storage, private dependencies and source fields. */
export function indexReadSignature(handle: IndexHandle): IndexReadSignature {
  const { kind, mode, key, include, parameters, itemId, arms, access } = handle;
  const { audience: _, ...publicAccess } = access ?? {};
  const search = (handle as PackagePlan).search;
  return {
    kind,
    mode,
    key,
    include,
    ...(parameters && { parameters }),
    ...(itemId && { itemId }),
    ...(arms && { arms: arms.map(({ alias: _, ...arm }) => arm) }),
    ...(access?.scope && { access: publicAccess }),
    ...(search && { search: describeSearch(search) }),
    ...(handle.dependencies.some(
      (dep) => dep.kind === "operations" || dep.kind === "external",
    ) && {
      cut: { required: true as const, kinds: ["streams", "snapshot"] as const },
    }),
  };
}

export function indexPublicationResult(handle: IndexHandle): JsonValue {
  const { search, cut } = indexReadSignature(handle);
  return immutableIndexData({
    ...(search && { search }),
    ...(cut && { cut }),
    kind: handle.kind,
    mode: handle.mode,
    key: handle.key,
    include: handle.include,
    itemId: handle.itemId ?? null,
    arms: handle.arms ?? null,
    parameters: handle.parameters ?? {},
  }) as unknown as JsonValue;
}
