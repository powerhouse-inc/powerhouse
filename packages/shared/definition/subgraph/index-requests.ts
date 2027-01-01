import type { IndexReadSignature } from "../compiler/indexes/signature.js";
import { ph } from "../dsl/field.js";
import type { ObjectFields } from "../dsl/types.js";

type Search = NonNullable<IndexReadSignature["search"]>;

function input(name: string, fields: ObjectFields) {
  return ph.ref(ph.input(name, { fields }), { required: true });
}

function channelFields(
  prefix: string,
  plan: Exclude<Search, { kind: "hybrid" }>,
): ObjectFields {
  const coordinates = ph.list(ph.Float({ required: true }));
  switch (plan.kind) {
    case "text":
      return {
        text: ph.String({ required: true }),
        mode: ph.ref(
          ph.enum(prefix + "Mode", { values: ["terms", "phrase", "prefix"] }),
          { required: true },
        ),
      };
    case "spatial":
      return {
        nearest: coordinates,
        box: coordinates,
        center: coordinates,
        radius: ph.Float(),
        intersection: coordinates,
      };
    case "vector":
      return {
        vector: coordinates,
        text: ph.String(),
        model: ph.String(),
        revision: ph.String(),
        metric: ph.ref(
          ph.enum(prefix + "Metric", {
            values: ["cosine", "dot", "euclidean"],
          }),
        ),
      };
  }
}

function searchFields(prefix: string, search: Search): ObjectFields {
  if (search.kind !== "hybrid") return channelFields(prefix, search);
  const entries = search.channels.map((channel, i) => {
    const name = prefix + "Channel" + i;
    return ["c" + i, input(name, channelFields(name, channel))] as const;
  });
  return {
    channels: input(prefix + "Channels", Object.fromEntries(entries)),
    ...(search.ranking === "bounded" && {
      bounded: ph.Boolean({ required: true }),
    }),
  };
}

function historyCut(prefix: string) {
  const required = ph.String({ required: true });
  const stream = input(prefix + "Stream", {
    source: required,
    documentId: required,
    branch: required,
    scope: required,
    // GraphQL Int cannot carry every safe operation ordinal. The reader checks integrality.
    through: ph.Float({ required: true }),
    evidence: required,
  });
  return input(prefix + "Cut", {
    kind: ph.ref(
      ph.enum(prefix + "CutKind", { values: ["streams", "snapshot"] }),
      { required: true },
    ),
    streams: ph.list(stream),
    snapshot: ph.String(),
  });
}

export function requestFields(
  prefix: string,
  signature: IndexReadSignature,
): ObjectFields {
  return {
    ...(signature.search && {
      search: input(prefix + "Search", {
        ...searchFields(prefix, signature.search),
        externalProcessing: ph.String(),
      }),
    }),
    ...(signature.cut && { cut: historyCut(prefix) }),
  };
}

export function hybridRanking(prefix: string) {
  return ph.ref(
    ph.object(prefix + "Ranking", {
      fields: {
        guarantee: ph.ref(
          ph.enum(prefix + "Guarantee", { values: ["exact", "bounded"] }),
          { required: true },
        ),
        fusion: ph.String({ required: true }),
        depths: ph.list(ph.Int({ required: true }), { required: true }),
      },
    }),
    { required: true },
  );
}
