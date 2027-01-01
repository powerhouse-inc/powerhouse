import type {
  AnyFieldDescriptor,
  EnumDescriptor,
  SourceOf,
} from "../../../dsl/types.js";
import type { IndexScalar } from "../contract.js";
import { checkedBucket } from "./buckets.js";
import { ModelIndexError, record } from "../model/error.js";
import { indexFieldForDescriptor } from "../model/fields.js";
import type { Relation } from "../relations/authoring.js";
import type { SourceModule } from "../relations/plan.js";
import type {
  ExternalFactBinding,
  HistoryBucket,
  HistoryCut,
  HistoryDisposition,
  HistoryEventTime,
  HistoryMembership,
  HistoryMode,
  HistoryScope,
  OperationsBinding,
} from "./contract.js";
import { eventFields, historySourceFields } from "./source.js";

function hasOwner(value: unknown): boolean {
  if (
    !value ||
    typeof value !== "object" ||
    !("documentModel" in value) ||
    !("definition" in value)
  )
    return false;
  const doc = value.documentModel;
  if (!doc || typeof doc !== "object" || !("global" in doc)) return false;
  const global = doc.global;
  return (
    !!global &&
    typeof global === "object" &&
    "id" in global &&
    typeof global.id === "string" &&
    !!global.id
  );
}

interface EventModel extends SourceModule {
  readonly actions: Readonly<
    Record<
      string,
      (...args: never[]) => { type: string; scope: string; input: unknown }
    >
  >;
}

type Actions<M extends EventModel, S extends HistoryScope> = Extract<
  ReturnType<M["actions"][keyof M["actions"]]>,
  { scope: S }
>;
type Input<M extends EventModel, S extends HistoryScope, T> = Extract<
  Actions<M, S>,
  { type: T }
>["input"];
type Scalars<T> = {
  [K in keyof T]-?: T[K] extends IndexScalar | undefined ? K : never;
}[keyof T] &
  string;
type EventSelection<
  M extends EventModel,
  S extends HistoryScope,
  H extends HistoryMode,
> = {
  readonly [K in Actions<M, S>["type"]]?: readonly Scalars<Input<M, S, K>>[];
} & (H extends "recorded"
  ? { readonly RETRACT?: readonly []; readonly NOOP?: readonly [] }
  : object);
type Selection = Readonly<Record<string, readonly string[]>>;
type EventValue<
  M extends EventModel,
  S extends HistoryScope,
  E extends Selection,
  K extends string,
> = {
  [T in keyof E]: K extends E[T][number]
    ? K extends keyof Input<M, S, T>
      ?
          | Exclude<Input<M, S, T>[K], undefined>
          | (undefined extends Input<M, S, T>[K] ? null : never)
      : never
    : null;
}[keyof E];
type EventColumns<
  M extends EventModel,
  S extends HistoryScope,
  E extends Selection,
  H extends HistoryMode,
  B,
> = {
  [K in E[keyof E][number]]:
    | EventValue<M, S, E, K>
    | (H extends "recorded" ? null : never);
} & {
  $id: string;
  $itemId: string;
  eventType: keyof E & string;
  eventTime: string;
} & (B extends HistoryBucket
    ? { bucketStart: string; bucketEnd: string }
    : object) &
  (H extends "recorded"
    ? {
        origin: string;
        position: number;
        logicalId: string;
        disposition: HistoryDisposition;
        corrects: string | null;
        correctedBy: string | null;
      }
    : object);

export function operations<
  const M extends EventModel,
  const S extends HistoryScope,
  const H extends HistoryMode,
  const E extends Selection,
  const B extends HistoryBucket | undefined = undefined,
>(
  options: {
    readonly source: "operations";
    readonly model: M;
    readonly scope: S;
    readonly history: H;
    readonly events: E &
      EventSelection<NoInfer<M>, NoInfer<S>, NoInfer<H>> &
      Record<
        Exclude<
          keyof E,
          keyof EventSelection<NoInfer<M>, NoInfer<S>, NoInfer<H>>
        >,
        never
      >;
    readonly purpose: string;
    readonly audience: string;
    readonly time: HistoryEventTime;
    readonly bucket?: B;
    readonly correction: "replay";
    readonly membership: HistoryMembership;
  } & (H extends "recorded"
    ? { readonly origin: string }
    : { readonly origin?: never }),
): Relation<EventColumns<M, S, E, H, B>, { cut: HistoryCut }> {
  const data = record(
    options,
    ["sources"],
    [
      "source",
      "model",
      "scope",
      "history",
      "events",
      "purpose",
      "audience",
      "time",
      "bucket",
      "correction",
      "membership",
      "origin",
    ],
  );
  const {
    source,
    model,
    scope,
    history,
    events,
    purpose,
    audience,
    time,
    bucket,
    correction,
    membership,
    origin,
  } = options;
  if (
    data.source !== "operations" ||
    !hasOwner(model) ||
    (history !== "recorded" &&
      (history !== "effective" || Object.hasOwn(options, "origin")))
  ) {
    throw new ModelIndexError(
      "SOURCE",
      "Declare effective or recorded history from a materialized model.",
    );
  }
  const mode =
    history === "recorded"
      ? { history: "recorded" as const, origin: origin ?? "" }
      : { history: "effective" as const };
  const binding: OperationsBinding = {
    kind: source,
    documentType: model.documentModel.global.id,
    version: model.version,
    ...mode,
    scope,
    events: eventFields(model, scope, events),
    purpose,
    audience,
    time,
    correction,
    membership,
    ...(bucket !== undefined && {
      bucket: checkedBucket(bucket, "declaration"),
    }),
  };
  historySourceFields(binding, [model]);
  return { bindings: [binding] };
}

type Descriptors = Readonly<
  Record<string, AnyFieldDescriptor | EnumDescriptor>
>;
export function externalFacts<const F extends Descriptors>(options: {
  readonly source: "external";
  readonly model: SourceModule;
  readonly adapter: string;
  readonly version: number;
  readonly purpose: string;
  readonly audience: string;
  readonly fields: F;
}): Relation<
  { $id: string; $itemId: string } & { [K in keyof F]: SourceOf<F[K]> },
  { cut: HistoryCut }
> {
  const data = record(
    options,
    ["sources"],
    ["source", "model", "adapter", "version", "purpose", "audience", "fields"],
  );
  const { source, model, adapter, version, purpose, audience } = options;
  if (data.source !== "external" || !hasOwner(model)) {
    throw new ModelIndexError(
      "SOURCE",
      "Bind an external adapter to a materialized model.",
    );
  }
  const fields = Object.entries(record(options.fields, ["sources", "fields"]));
  const binding: ExternalFactBinding = {
    kind: source,
    documentType: model.documentModel.global.id,
    version: model.version,
    scope: "global",
    adapter,
    adapterVersion: version,
    purpose,
    audience,
    fields: Object.fromEntries(
      fields.map(([name, value]) => [name, indexFieldForDescriptor(value)]),
    ),
  };
  historySourceFields(binding, [model]);
  return { bindings: [binding] };
}
