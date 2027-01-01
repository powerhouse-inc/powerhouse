import { z } from "zod";
import {
  digestSchema,
  idSchema,
  nameSchema,
  versionSchema,
} from "./contract.js";
import {
  changeSchema,
  jsonSchema,
  requiredFeatures,
  sourceSchema,
  specifierSchema,
} from "./schemas.js";

const names = z.array(nameSchema);
const proofs = z.array(
  z.enum([
    "source",
    "identity",
    "scope",
    "visibility",
    "structure",
    "order",
    "bounds",
    "mapping",
    "schema",
    "operations",
    "selection",
  ]),
);
const field = z.looseObject({
  source: specifierSchema,
  line: versionSchema,
  coordinate: nameSchema,
  status: z.enum([
    "convertible",
    "needs-mapping",
    "refused",
    "converted",
    "unchanged",
  ]),
  plan: idSchema.nullable(),
  binding: z
    .looseObject({
      public: z.literal(true),
      constant: z.xor([z.string(), z.boolean(), z.number()]),
    })
    .optional(),
  scope: z.looseObject({ drive: nameSchema }).nullable(),
  columns: z.record(nameSchema, z.array(nameSchema).min(1).nullable()),
  declaredColumn: nameSchema.optional(),
  column: nameSchema.optional(),
  table: nameSchema.optional(),
  missingProof: proofs,
});
const verdict = z.enum(["passed", "failed", "unverified"]);
const parity = z.looseObject({
  schema: verdict,
  operations: verdict,
  schemas: z.array(
    z.looseObject({
      source: specifierSchema,
      previous: nameSchema,
      candidate: nameSchema,
      diff: z.array(
        z.looseObject({
          coordinate: nameSchema,
          previous: z.string().nullable(),
          candidate: z.string().nullable(),
        }),
      ),
    }),
  ),
  cases: z.array(
    z.looseObject({
      source: specifierSchema,
      index: z.int().nonnegative(),
      status: verdict,
      reason: nameSchema.optional(),
      reviewedDenial: nameSchema.optional(),
    }),
  ),
});
const schema = z.looseObject({
  kind: z.literal("powerhouse.index-migration"),
  formatVersion: z.literal(1),
  requiredFeatures,
  dryRun: z.boolean(),
  status: z.enum(["ready", "applied", "unchanged", "blocked", "failed"]),
  planDigest: digestSchema,
  fields: z.array(field),
  parity: parity.nullable(),
  comparison: z
    .looseObject({
      candidateDigest: digestSchema,
      baselineDigest: digestSchema.optional(),
      changes: z.array(changeSchema),
    })
    .optional(),
  diff: z.string(),
  diagnostics: z.array(
    z.looseObject({
      code: nameSchema,
      severity: z.enum(["error", "warning"]),
      source: sourceSchema,
      line: versionSchema,
      field: nameSchema,
      missingProof: proofs,
      message: nameSchema,
      repair: nameSchema,
    }),
  ),
  inventory: z
    .looseObject({
      compiled: names,
      operations: names,
      workflows: names,
      tables: names,
      exports: z
        .array(z.looseObject({ source: specifierSchema, names }))
        .optional(),
    })
    .optional(),
});

/** @experimental The package-wide decision returned by ph migrate --subgraphs --json. */
export type IndexMigrationReport = z.infer<typeof schema>;

/** @experimental Versioned interchange schema. Use the parser to check decision consistency as well. */
export const indexMigrationSchemaV1 = jsonSchema(
  schema,
  "powerhouse.index-migration v1",
);

/** @experimental Checks the report envelope and the evidence behind its decision. */
export function parseIndexMigrationReport(
  value: unknown,
): IndexMigrationReport {
  const report = schema.parse(value);
  const { status, fields, parity, dryRun, diff } = report;
  const unsuccessful = status === "blocked" || status === "failed";
  const errors = report.diagnostics.some(
    (diagnostic) => diagnostic.severity === "error",
  );
  if (
    unsuccessful !== errors ||
    (status === "ready" && !dryRun) ||
    (status === "applied" && dryRun) ||
    (status === "unchanged" &&
      (diff || parity || fields.some((item) => item.status !== "unchanged"))) ||
    ((status === "ready" || status === "applied") && !diff) ||
    fields.some((item) => item.status === "converted" && status !== "applied")
  ) {
    throw new TypeError(
      "The migration decision contradicts the run mode, diagnostics, fields or diff.",
    );
  }
  let previous = "";
  for (const item of fields) {
    const key = item.source + "\0" + item.coordinate;
    if (key < previous)
      throw new TypeError("Sort migration fields by source and coordinate.");
    previous = key;
    if (item.plan && item.binding)
      throw new TypeError("A public constant cannot also have a data plan.");
    if (unsuccessful || item.status === "unchanged") continue;
    if (
      item.status !== (dryRun ? "convertible" : "converted") ||
      item.missingProof.length ||
      !(item.binding || item.plan) ||
      !parity ||
      !parity.schemas.some((evidence) => evidence.source === item.source) ||
      !parity.cases.some((evidence) => evidence.source === item.source)
    ) {
      throw new TypeError(
        "An approved migration field is missing proof or matching parity evidence.",
      );
    }
  }
  if (
    !unsuccessful &&
    parity &&
    (parity.schema !== "passed" ||
      parity.operations !== "passed" ||
      !parity.schemas.length ||
      !parity.cases.length ||
      parity.schemas.some(
        (evidence) =>
          evidence.diff.length || evidence.previous !== evidence.candidate,
      ) ||
      parity.cases.some((evidence) => evidence.status !== "passed"))
  ) {
    throw new TypeError(
      "A migration requires verified schema and operation parity.",
    );
  }
  return report;
}
