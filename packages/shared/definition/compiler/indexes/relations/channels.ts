import type { IndexHit } from "../contract.js";

interface Text {
  readonly kind: "text";
  readonly fields: readonly string[];
  readonly analyzer: "english-v1";
  readonly weights?: Readonly<Record<string, number>>;
}
interface Spatial {
  readonly kind: "spatial";
  readonly fields: readonly [longitude: string, latitude: string];
  readonly system: "WGS84";
  readonly units: "meters" | "kilometers";
}
export interface Vector {
  readonly kind: "vector";
  readonly fields: readonly string[];
  readonly model: string;
  readonly revision: string;
  readonly dimensions: number;
  readonly metric: "cosine" | "euclidean" | "dot";
  readonly normalization: "none" | "l2";
}
export type Channel = Text | Spatial | Vector;
type Hybrid = {
  readonly kind: "hybrid";
  readonly channels: readonly (Channel & {
    readonly weight: number;
    readonly budget: number;
  })[];
  readonly ranking?: "exact" | "bounded";
  readonly fusion: "rrf-v1";
  readonly constant: number;
};
export type SearchPlan = Channel | Hybrid;
export type SearchDeclaration =
  | { readonly kind?: "ordered"; readonly key: readonly string[] }
  | (SearchPlan & { readonly key?: never });
export type Point = readonly [longitude: number, latitude: number];
export type TextQuery = { text: string; mode: "terms" | "phrase" | "prefix" };
export type SpatialQuery =
  | { nearest: Point }
  | { box: readonly [number, number, number, number] }
  | { radius: number; center: Point }
  | { intersection: Point };
export type VectorInput = {
  vector: readonly number[];
  text?: never;
};
export type VectorQuery = (VectorInput | { text: string; vector?: never }) & {
  model?: string;
  revision?: string;
  metric?: Vector["metric"];
};
type QueryFor<C> = C extends Text
  ? TextQuery
  : C extends Spatial
    ? SpatialQuery
    : C extends Vector
      ? VectorQuery
      : never;
type ChannelQueries<A> = { readonly [K in keyof A]: QueryFor<A[K]> };
type ProcessingRequest<T> = T extends object
  ? {
      [K in keyof (T & { externalProcessing?: string })]: (T & {
        externalProcessing?: string;
      })[K];
    }
  : never;
export type SearchArgs<D> = D extends Hybrid
  ? {
      search: ProcessingRequest<
        { channels: ChannelQueries<D["channels"]> } & (D extends {
          ranking: "bounded";
        }
          ? { bounded: true }
          : { bounded?: never })
      >;
    }
  : D extends Channel
    ? { search: ProcessingRequest<QueryFor<D>> }
    : object;
export type Ranking = {
  readonly guarantee: "exact" | "bounded";
  readonly fusion: "rrf-v1";
  readonly depths: readonly number[];
};
export type RankedHits = readonly IndexHit[] & {
  readonly ranking?: Ranking;
  readonly partial?: true;
};

export const searchKeys = {
  ordered: ["key", "order"],
  text: ["fields", "analyzer", "weights"],
  spatial: ["fields", "system", "units"],
  vector: [
    "fields",
    "model",
    "revision",
    "dimensions",
    "metric",
    "normalization",
  ],
  hybrid: ["channels", "ranking", "fusion", "constant"],
} as const;
