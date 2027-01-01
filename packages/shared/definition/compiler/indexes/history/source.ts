import { canonicalJson } from "../../../kernel/primitives.js";
import type { IndexAccess, IndexDependency, IndexField } from "../contract.js";
import { checkedBucket } from "./buckets.js";
import { array, checkName, ModelIndexError, record } from "../model/error.js";
import { scalarField, validateModelField } from "../model/fields.js";
import { schemaForModule } from "../model/schema.js";
import type { SourceModule } from "../relations/plan.js";
import type {
  HistoryBinding,
  HistoryFields,
  OperationsBinding,
} from "./contract.js";

const root = ["sources"];
const metadata = new Set([
  "eventType",
  "eventTime",
  "bucketStart",
  "bucketEnd",
  "position",
  "logicalId",
  "origin",
  "disposition",
  "correctedBy",
  "corrects",
]);
const privateField =
  /^(?:signer|signatures?|credentials?|password(?:Hash)?|passphrase|(?:client)?secret|auth(?:orization)?(?:State)?|(?:access|refresh|bearer|session|id)?Token|apiKey|privateKey|jwt)$/iu;
const sourceKeys = [
  "kind",
  "scope",
  "purpose",
  "audience",
  "documentType",
  "version",
];
const text = scalarField("String");
const instant = scalarField("DateTime");

export function isHistoryBinding(value: unknown): value is HistoryBinding {
  return (
    typeof value === "object" &&
    value !== null &&
    "kind" in value &&
    (value.kind === "operations" || value.kind === "external")
  );
}

function invalid(message: string): never {
  throw new ModelIndexError("SOURCE", message, root);
}

function requireName(value: unknown, name: string): void {
  if (
    typeof value !== "string" ||
    !value ||
    value !== value.trim() ||
    value.includes("\0")
  ) {
    throw new ModelIndexError("ACCESS", "Declare a nonempty " + name + ".", [
      ...root,
      name,
    ]);
  }
}

function checkField(name: string): void {
  checkName(name, [...root, name]);
  if (metadata.has(name) || privateField.test(name.replaceAll("_", ""))) {
    throw new ModelIndexError(
      "ACCESS",
      "Choose a domain field outside reserved event and credential metadata.",
      [...root, name],
    );
  }
}

function checkEvents(
  source: OperationsBinding,
  data: Readonly<Record<string, unknown>>,
): HistoryFields {
  const { history, time, events, bucket } = source;
  if (history === "recorded") requireName(source.origin, "origin");
  else if (data.history !== "effective" || Object.hasOwn(source, "origin"))
    invalid("Choose effective history or a named recorded origin.");
  if (data.membership !== "current" && data.membership !== "atEvent")
    invalid("Choose current or atEvent membership.");
  if (data.correction !== "replay")
    invalid("Corrections must replay the affected stream.");
  if (time !== "timestampUtcMs") {
    record(time, [...root, "time"], ["input"]);
    checkField(time.input);
  }
  if (bucket !== undefined) checkedBucket(bucket, "plan");
  const types = Object.keys(record(events, [...root, "events"]));
  if (!types.length) invalid("Declare at least one domain event.");
  const result: Record<string, IndexField> = {
    eventTime: instant,
    eventType: text,
  };
  if (bucket)
    Object.assign(result, { bucketStart: instant, bucketEnd: instant });
  if (history === "recorded") {
    Object.assign(result, {
      origin: text,
      position: scalarField("Int"),
      logicalId: text,
      disposition: text,
      correctedBy: scalarField("String", true),
      corrects: scalarField("String", true),
    });
  }
  for (const type of types) {
    const path = [...root, "events", type];
    checkName(type, path);
    const fields = events[type];
    const names = Object.keys(record(fields, path));
    if (
      (type === "NOOP" || type === "RETRACT") &&
      (history !== "recorded" || names.length)
    ) {
      invalid("Control records permit only recorded disposition metadata.");
    }
    if (
      time !== "timestampUtcMs" &&
      (!Object.hasOwn(fields, time.input) ||
        fields[time.input].nullable ||
        !["date-v1", "datetime-v1"].includes(fields[time.input].codec))
    ) {
      invalid(
        "Every event must include the required date or date-time field used for event time.",
      );
    }
    for (const name of names) {
      checkField(name);
      const field = fields[name];
      validateModelField(field, [...path, name]);
      const nullable =
        history === "recorded" ||
        field.nullable ||
        types.some((key) => !Object.hasOwn(events[key], name));
      const previous = Object.hasOwn(result, name) ? result[name] : undefined;
      if (
        previous &&
        canonicalJson({ ...previous, nullable: false }) !==
          canonicalJson({ ...field, nullable: false })
      ) {
        invalid(
          "The same event field must use a compatible codec across event classes.",
        );
      }
      result[name] = {
        ...field,
        nullable: nullable || previous?.nullable === true,
      };
    }
  }
  return result;
}

export function eventFields(
  module: SourceModule,
  scope: string,
  declarations: unknown,
): OperationsBinding["events"] {
  const schema = schemaForModule(module);
  const spec = module.definition.specifications.find(
    (candidate) => candidate.version === module.version,
  );
  if (!spec) invalid("The event model version is missing.");
  const operations = spec.modules.flatMap((part) => part.operations);
  return Object.fromEntries(
    Object.entries(record(declarations, [...root, "events"])).map(
      ([type, selected]) => {
        const path = [...root, "events", type];
        const names = array(selected, path);
        if (new Set(names).size !== names.length)
          invalid("List each event field once.");
        if (type === "NOOP" || type === "RETRACT") {
          if (names.length)
            invalid("Control rows cannot expose action inputs.");
          return [type, {}];
        }
        const matches = operations.filter(
          (op) => op.actionType === type && op.scope === scope,
        );
        if (matches.length !== 1)
          throw new ModelIndexError(
            "SOURCE",
            "Bind a declared event in the selected scope.",
            path,
          );
        const fields = names.map((name) => {
          checkName(name, path);
          const input = matches[0].input?.fields.find(
            (field) => field.name === name,
          );
          if (!input)
            throw new ModelIndexError(
              "PATH",
              "The event input has no such field.",
              [...path, name],
            );
          return [name, schema.field(input.type)];
        });
        return [type, Object.fromEntries(fields)];
      },
    ),
  );
}

export function historySourceFields(
  source: HistoryBinding,
  modules?: readonly SourceModule[],
): HistoryFields {
  const operations = source.kind === "operations";
  const data = record(
    source,
    root,
    operations
      ? [
          ...sourceKeys,
          "events",
          "time",
          "bucket",
          "membership",
          "correction",
          "history",
          "origin",
        ]
      : [...sourceKeys, "fields", "adapter", "adapterVersion"],
  );
  requireName(source.documentType, "documentType");
  requireName(source.purpose, "purpose");
  requireName(source.audience, "audience");
  if (
    !Number.isSafeInteger(source.version) ||
    source.version < 1 ||
    (data.scope !== "global" && data.scope !== "local")
  )
    invalid("An exact model version and domain scope are required.");
  const module = modules?.find(
    (m) =>
      m.documentModel.global.id === source.documentType &&
      m.version === source.version,
  );
  if (modules && !module)
    invalid("The required history model version is missing.");
  const identity = { $id: text, $itemId: text };
  if (operations) {
    const fields = checkEvents(source, data);
    if (module) {
      const selected = Object.fromEntries(
        Object.entries(source.events).map(([name, event]) => [
          name,
          Object.keys(event),
        ]),
      );
      if (
        canonicalJson(eventFields(module, source.scope, selected)) !==
        canonicalJson(source.events)
      ) {
        invalid("The event projection disagrees with the bound model version.");
      }
    }
    return { ...identity, ...fields };
  }
  if (
    data.kind !== "external" ||
    data.scope !== "global" ||
    !Number.isSafeInteger(source.adapterVersion) ||
    source.adapterVersion < 1
  ) {
    invalid("Require a versioned, document-backed external source.");
  }
  requireName(source.adapter, "adapter");
  const names = Object.keys(record(source.fields, [...root, "fields"]));
  if (!names.length) invalid("Declare the external fact fields.");
  for (const name of names) {
    checkField(name);
    validateModelField(source.fields[name], [...root, "fields", name]);
  }
  if (module) schemaForModule(module);
  return { ...identity, ...source.fields };
}

export function historyDependency(
  source: HistoryBinding,
  alias: string,
  names: readonly string[],
  access?: IndexAccess,
): IndexDependency {
  if (
    source.kind === "operations" &&
    source.membership === "atEvent" &&
    access?.scope !== "drive"
  ) {
    throw new ModelIndexError(
      "ACCESS",
      "atEvent needs a readable drive binding.",
      ["sources", alias, "membership"],
    );
  }
  const fields = historySourceFields(source);
  if (names.some((name) => !Object.hasOwn(fields, name)))
    invalid("Unknown event or fact column.");
  return {
    kind: source.kind,
    alias,
    documentType: source.documentType,
    version: source.version,
    paths: [
      ["header", "id"],
      ["state", source.scope],
    ],
    audiences: [source.audience],
  };
}
