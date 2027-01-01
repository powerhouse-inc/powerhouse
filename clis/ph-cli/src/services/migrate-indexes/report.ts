import type {
  LegacyIndexField,
  LegacyIndexSource,
  IndexMigrationMapping,
} from "@powerhousedao/codegen";
import type { IndexReview } from "document-model/tooling";

export type Proof =
  | "source"
  | "identity"
  | "scope"
  | "visibility"
  | "structure"
  | "order"
  | "bounds"
  | "mapping"
  | "schema"
  | "operations"
  | "selection";
export type FieldStatus =
  | "convertible"
  | "needs-mapping"
  | "refused"
  | "converted"
  | "unchanged";
export type Field = {
  source: string;
  line: number;
  coordinate: string;
  status: FieldStatus;
  plan: readonly [string, number, string] | readonly [string, string] | null;
  binding?: { public: true; constant: string | boolean | number };
  scope: { drive: string } | null;
  columns: Readonly<Record<string, readonly string[] | null>>;
  declaredColumn?: string;
  column?: string;
  table?: string;
  missingProof: Proof[];
};

export type Diagnostic = {
  code: "PH-INDEX-MIGRATION-REQUIRED" | "PH-INDEX-MIGRATION-FAILED";
  severity: "error";
  source: { specifier: string };
  line: number;
  field: string;
  missingProof: Proof[];
  message: string;
  repair: string;
};

type Verdict = "passed" | "failed" | "unverified";
export type SchemaComparison = {
  source: string;
  previous: string;
  candidate: string;
  diff: readonly {
    coordinate: string;
    previous: string | null;
    candidate: string | null;
  }[];
};
export type Parity = {
  schema: Verdict;
  operations: Verdict;
  schemas: SchemaComparison[];
  cases: {
    source: string;
    index: number;
    status: Verdict;
    reason?: string;
    reviewedDenial?: string;
  }[];
};

export type MigrationReport = {
  kind: "powerhouse.index-migration";
  formatVersion: 1;
  dryRun: boolean;
  status: "ready" | "applied" | "unchanged" | "blocked" | "failed";
  planDigest: string;
  fields: Field[];
  parity: Parity | null;
  comparison?: {
    candidateDigest: string;
    baselineDigest?: string;
    changes: IndexReview["changes"];
  };
  diff: string;
  diagnostics: Diagnostic[];
  inventory: {
    compiled: string[];
    exports: { source: string; names: readonly string[] }[];
    operations: string[];
    workflows: string[];
    tables: string[];
  };
};

export function newReport(dryRun: boolean): MigrationReport {
  return {
    kind: "powerhouse.index-migration",
    formatVersion: 1,
    dryRun,
    status: "failed",
    planDigest: "",
    fields: [],
    parity: null,
    diff: "",
    diagnostics: [],
    inventory: {
      compiled: [],
      exports: [],
      operations: [],
      workflows: [],
      tables: [],
    },
  };
}

export function fieldReport(
  source: LegacyIndexSource,
  entry: LegacyIndexField | undefined,
  mapping: IndexMigrationMapping["fields"][number] | undefined,
): Field {
  const query = entry?.query;
  const column = entry?.column;
  const mapped = mapping && "columns" in mapping ? mapping.columns : undefined;
  const columns = new Set([
    ...(column ? [column] : []),
    ...(query?.kind === "list" ? Object.values(query.select) : []),
    ...(query?.kind === "list" ? query.order.map((item) => item.column) : []),
    ...Object.keys(mapped ?? {}),
  ]);
  return {
    source: source.source,
    line: entry?.line ?? source.line,
    coordinate: entry?.coordinate ?? "*",
    status: "convertible",
    plan: mapping && "plan" in mapping ? mapping.plan : null,
    ...(query?.kind === "constant" &&
      entry?.rows === "public" && {
        binding: { public: true, constant: query.constant },
      }),
    scope: entry?.drive ? { drive: entry.drive } : null,
    columns: Object.fromEntries(
      [...columns].sort().map((name) => [name, mapped?.[name] ?? null]),
    ),
    ...(entry?.declaredColumn && { declaredColumn: entry.declaredColumn }),
    ...(column && { column }),
    ...(query?.kind === "list" && { table: query.table }),
    missingProof: [],
  };
}

export function block(
  report: MigrationReport,
  field: Field,
  missingProof: readonly Proof[],
  message: string,
  repair: string,
  refused = false,
) {
  if (refused) field.status = "refused";
  else if (field.status !== "refused") field.status = "needs-mapping";
  for (const proof of missingProof)
    if (!field.missingProof.includes(proof)) field.missingProof.push(proof);
  report.diagnostics.push({
    code: "PH-INDEX-MIGRATION-REQUIRED",
    severity: "error",
    source: { specifier: field.source },
    line: field.line,
    field: field.coordinate,
    missingProof: [...missingProof],
    message,
    repair,
  });
}

export function problem(
  report: MigrationReport,
  message: string,
  repair: string,
  source = "./package.json",
  failed = false,
) {
  report.diagnostics.push({
    code: failed ? "PH-INDEX-MIGRATION-FAILED" : "PH-INDEX-MIGRATION-REQUIRED",
    severity: "error",
    source: { specifier: source },
    line: 1,
    field: "*",
    missingProof: [],
    message,
    repair,
  });
}

export function renderMigration(report: MigrationReport): string {
  const diagnostics = report.diagnostics
    .map(
      ({ source, line, field, code, missingProof, message, repair }) =>
        `${source.specifier}:${line} ${field} ${code} ${message}` +
        (missingProof.length
          ? ` Missing proof for ${missingProof.join(", ")}.`
          : "") +
        "\n  " +
        repair +
        "\n",
    )
    .join("");
  return (
    diagnostics +
    report.diff +
    `Subgraph migration ${report.status}.\n` +
    (report.status === "ready" ? `Plan digest ${report.planDigest}\n` : "")
  );
}
