import {
  indexSearchSchema,
  indexCutSchema,
} from "@powerhousedao/shared/definition/internal";
import { z } from "zod";
import {
  accessSchema,
  dependencySchema,
  digestSchema,
  fieldSchema,
  handleSchema,
  idSchema,
  keySchema,
  nameSchema,
  parameterSchema,
  restrictionSchema,
  versionSchema,
} from "./contract.js";
import { changeActions, changeCauses, changeKinds } from "./types.js";

export const requiredFeatures = z.array(z.never()).max(0).optional();
export const specifierSchema = z
  .string()
  .regex(/^\.\/(?!(?:.*\/)?\.\.(?:\/|$))[^\\]+$/u)
  .refine((value) => !value.includes("\0"));
export const sourceSchema = z.looseObject({
  specifier: specifierSchema,
  exportPath: z.array(nameSchema).optional(),
});
const names = z.array(nameSchema);
const versions = z.array(versionSchema);
const jsonRecord = z.record(nameSchema, z.unknown());
const strings = z.record(nameSchema, nameSchema);
const tracePath = z.array(z.union([nameSchema, z.int().nonnegative()]));
export const operatorSchema = z.looseObject({
  name: nameSchema,
  version: versionSchema,
  timeZoneDatabase: nameSchema.optional(),
});
const endpoint = z.looseObject({
  target: tracePath.min(1),
  via: z.array(
    operatorSchema.extend({
      argument: z.int().nonnegative(),
      role: z.enum(["when", "then", "else"]).optional(),
    }),
  ),
  codec: nameSchema.optional(),
});
export const traceSchema = z.looseObject({
  strategy: z.enum(["model", "materialized", "query"]),
  scope: handleSchema.shape.scope,
  access: accessSchema,
  pushdownRequirements: names,
  fields: z.array(
    z.union([
      endpoint.extend({
        alias: nameSchema,
        path: tracePath,
        binding: nameSchema.optional(),
        literal: z.never().optional(),
      }),
      endpoint.extend({
        literal: z.literal(true),
        alias: z.never().optional(),
        path: z.never().optional(),
      }),
    ]),
  ),
  selectors: z.array(
    z.looseObject({
      alias: nameSchema,
      id: z.tuple([nameSchema, versionSchema, nameSchema, z.literal("select")]),
      revision: versionSchema,
      decoder: z.literal(1),
      runtime: z.literal(1),
      programDigest: digestSchema.optional(),
      inputs: z.record(nameSchema, names).optional(),
      reads: names.optional(),
    }),
  ),
  parameters: z.array(
    z.looseObject({
      name: nameSchema,
      position: z.int().nonnegative(),
      field: parameterSchema,
    }),
  ),
});
const identity = z.union([fieldSchema, z.array(fieldSchema).min(1)]);
const arms = z.array(
  z.looseObject({
    mode: z.enum(["row", "group", "distinct", "folder"]),
    alias: nameSchema.optional(),
    itemId: identity.optional(),
  }),
);
export const signatureSchema = z.looseObject({
  search: indexSearchSchema.optional(),
  cut: indexCutSchema.optional(),
  kind: handleSchema.shape.kind,
  mode: handleSchema.shape.mode,
  key: z.array(keySchema),
  include: z.record(nameSchema, fieldSchema),
  itemId: identity.optional(),
  parameters: z.record(nameSchema, parameterSchema).optional(),
  access: accessSchema.optional(),
  arms: arms.optional(),
});
const description = {
  id: idSchema,
  declaration: sourceSchema,
  handle: z.looseObject({
    specifier: nameSchema,
    exportPath: z.array(nameSchema).min(2),
  }),
  signature: signatureSchema,
  coverage: z.array(
    z.union([
      z.looseObject({
        documentType: nameSchema,
        coveredVersions: versions,
        uncoveredVersions: versions,
        inventory: z.never().optional(),
      }),
      z.looseObject({
        documentType: nameSchema,
        coveredVersions: versions,
        inventory: z.literal("unknown"),
        uncoveredVersions: z.never().optional(),
      }),
    ]),
  ),
  requiredCapabilities: names,
  operators: z.array(operatorSchema),
  latestAliases: names.optional(),
};
export const inspectionEntry = z.looseObject({
  ...description,
  name: nameSchema,
  kind: handleSchema.shape.kind,
  planDigest: digestSchema,
  scope: handleSchema.shape.scope,
  hit: z.looseObject({
    kind: handleSchema.shape.mode,
    itemId: z.union([nameSchema, z.array(nameSchema).min(1)]).optional(),
    arms: arms.optional(),
  }),
  key: z.array(keySchema),
  include: z.record(nameSchema, fieldSchema),
  sources: z.array(dependencySchema).min(1),
  access: accessSchema,
  parameters: z.record(nameSchema, parameterSchema),
  limits: z.record(nameSchema, z.number().nonnegative()),
  derivation: jsonRecord,
  trace: traceSchema.optional(),
  defaults: z.looseObject({
    consistency: z.enum(["complete", "eventual"]),
    failOnProjectionError: z.boolean(),
  }),
  example: jsonRecord,
});

const count = z.union([versionSchema, z.literal("all")]);
const binding = z.looseObject({
  role: z.literal("data"),
  typeName: nameSchema,
  fieldName: nameSchema,
  container: nameSchema,
  plan: z.union([idSchema, z.tuple([z.null(), nameSchema])]),
  planDigest: digestSchema,
  scope: strings,
  keyNames: names,
  armTypes: names.optional(),
  audience: nameSchema.optional(),
  arguments: strings,
  result: jsonRecord,
  list: z
    .looseObject({
      mapper: digestSchema,
      projection: z.record(
        nameSchema,
        z.union([
          z.tuple([z.literal("key"), z.int().nonnegative()]),
          z.tuple([z.literal("value"), nameSchema]),
          z.tuple([z.enum(["documentId", "branch", "itemId", "arm"])]),
        ]),
      ),
      limit: z.union([
        z.looseObject({ all: z.literal(true), max: versionSchema }),
        z.looseObject({
          argument: nameSchema,
          max: versionSchema,
          omitted: count.optional(),
          null: count.optional(),
        }),
      ]),
    })
    .optional(),
});
export const publicationSchema = z.looseObject({
  subgraph: nameSchema,
  coordinate: nameSchema,
  signature: digestSchema,
  target: idSchema,
  binding,
  wireNames: names,
  positions: z.array(z.int().nonnegative()),
  codecs: names,
  defaults: jsonRecord,
  example: jsonRecord,
});
export const changeSchema = z.looseObject({
  id: idSchema,
  publication: z.tuple([nameSchema, nameSchema]).optional(),
  beforeDigest: digestSchema.nullable().optional(),
  afterDigest: digestSchema.nullable().optional(),
  change: z.enum(changeKinds),
  causes: z.array(z.enum(changeCauses)),
  actions: z.array(z.enum(changeActions)),
  dependents: z.array(idSchema),
});
const selector = z.looseObject({
  formatVersion: z.literal(1),
  id: z.tuple([nameSchema, versionSchema, nameSchema, z.literal("select")]),
  revision: versionSchema,
  decoder: z.literal(1),
  runtime: z.literal(1),
  target: z.literal("portable"),
  toolchain: nameSchema,
  programDigest: digestSchema,
  artifactDigest: digestSchema,
  targetDigest: digestSchema,
  toolchainDigest: digestSchema,
  body: z.array(z.unknown()).min(1),
});
const identityFields = {
  formatVersion: z.literal(1),
  packageName: nameSchema,
  releaseLine: nameSchema,
  requiredFeatures,
};
export const manifestSchema = z.looseObject({
  kind: z.literal("powerhouse.index-manifest"),
  ...identityFields,
  packageVersion: nameSchema.optional(),
  catalogDigest: digestSchema,
  plans: z.array(z.looseObject({ ...description, plan: handleSchema })),
  restrictions: z.array(restrictionSchema),
  exportsRestrictions: z.boolean(),
  publications: z.array(publicationSchema),
  selectors: z.array(selector),
  sourceEvidence: z.looseObject({
    formatVersion: z.literal(1),
    files: z.array(
      z.looseObject({ specifier: specifierSchema, digest: digestSchema }),
    ),
    packages: z.array(z.looseObject({ name: nameSchema, version: nameSchema })),
  }),
});
export const absenceSchema = z.looseObject({
  kind: z.literal("powerhouse.index-baseline"),
  ...identityFields,
  state: z.literal("absent"),
  evidenceRef: nameSchema,
});
export const historySchema = z.looseObject({
  kind: z.literal("powerhouse.index-release-history"),
  formatVersion: z.literal(1),
  requiredFeatures,
  packages: z.array(
    z.looseObject({
      packageName: nameSchema,
      releaseLine: nameSchema,
      registration: z
        .discriminatedUnion("kind", [
          z.looseObject({
            kind: z.literal("initial"),
            evidenceRef: nameSchema,
          }),
          z.looseObject({
            kind: z.literal("pre-index"),
            evidenceRef: nameSchema,
            operations: names,
          }),
        ])
        .optional(),
      accepted: z.array(manifestSchema),
      migrations: z
        .array(
          z.looseObject({
            from: digestSchema,
            to: digestSchema,
            evidenceRef: nameSchema,
          }),
        )
        .optional(),
    }),
  ),
});
export const indexProfileSchema = z.looseObject({
  formatVersion: z.literal(1),
  requiredFeatures,
  indexes: z.looseObject({
    routes: z.array(
      z.discriminatedUnion("kind", [
        z.looseObject({
          kind: z.enum(["typed", "workflow", "tool", "routed"]),
          plans: z.array(idSchema),
        }),
        z.looseObject({
          kind: z.literal("graphql"),
          fields: z.array(z.tuple([nameSchema, nameSchema])),
        }),
      ]),
    ),
    audiences: z.record(
      nameSchema,
      z.looseObject({ policy: nameSchema, version: versionSchema }),
    ),
  }),
  capabilities: names,
  limits: z.record(nameSchema, z.number().nonnegative()),
});
export type IndexDeploymentProfile = z.infer<typeof indexProfileSchema>;

export function jsonSchema(schema: z.ZodType, title: string) {
  return Object.freeze({
    ...z.toJSONSchema(schema, {
      target: "draft-2020-12",
      reused: "ref",
      io: "input",
    }),
    title,
  });
}
export const indexManifestSchemaV1 = jsonSchema(
  manifestSchema,
  "powerhouse.index-manifest v1",
);
export const indexBaselineSchemaV1 = jsonSchema(
  absenceSchema,
  "powerhouse.index-baseline v1",
);
export const indexReleaseHistorySchemaV1 = jsonSchema(
  historySchema,
  "powerhouse.index-release-history v1",
);
export const indexDeploymentProfileSchemaV1 = jsonSchema(
  indexProfileSchema,
  "Powerhouse index deployment profile v1",
);
