import { dslDiagnostics } from "./diagnostic-codes.js";
import type { PowerhouseScalarName } from "@powerhousedao/shared/document-model";
import { z } from "zod";
import {
  type CatalogScalarDefinition,
  documentModelScalars,
  scalarCatalog,
} from "../../scalars/catalog.js";
import type { ScalarDefinition, ScalarValue } from "../../scalars/types.js";
import {
  registerScalarFactory,
  type ScalarFactoryRole,
  scalarFactoryRole,
} from "./descriptor-registry.js";
import { createScalarField } from "./field-options.js";
import type { ScalarBuilder, ScalarBuilderOptions } from "./types.js";

const BUILDER_NAMES = {
  Amount_Money: "Money",
  Amount_Percentage: "Percentage",
  Amount_Tokens: "Tokens",
  Amount_Fiat: "AmountFiat",
  Amount_Crypto: "AmountCrypto",
  Amount_Currency: "AmountCurrency",
} as const satisfies Partial<Record<PowerhouseScalarName, string>>;

type BuilderName<TName extends string> =
  TName extends keyof typeof BUILDER_NAMES
    ? (typeof BUILDER_NAMES)[TName]
    : TName;

function builderName(name: string): string {
  return Object.hasOwn(BUILDER_NAMES, name)
    ? BUILDER_NAMES[name as keyof typeof BUILDER_NAMES]
    : name;
}

type ScalarFactory<TValue, TCall extends string> = ScalarBuilder<TValue> & {
  readonly role: ScalarFactoryRole<TCall>;
  readonly kind: "scalar-factory";
};

function scalarFactory<TValue, TCall extends string>(
  call: TCall,
  name: string,
  validator: z.ZodType,
  definition?: ScalarDefinition,
): ScalarFactory<TValue, TCall> {
  const factory = (options?: ScalarBuilderOptions) =>
    createScalarField(name, validator, options, definition);
  return registerScalarFactory(
    Object.freeze(
      Object.assign(factory, {
        role: scalarFactoryRole(call),
        kind: "scalar-factory" as const,
      }),
    ),
  ) as unknown as ScalarFactory<TValue, TCall>;
}

export const builtInScalarFactories = {
  ID: scalarFactory<string, "ph.ID">("ph.ID", "ID", z.string()),
  String: scalarFactory<string, "ph.String">("ph.String", "String", z.string()),
  Boolean: scalarFactory<boolean, "ph.Boolean">(
    "ph.Boolean",
    "Boolean",
    z.boolean(),
  ),
  Int: scalarFactory<number, "ph.Int">("ph.Int", "Int", z.number()),
  Float: scalarFactory<number, "ph.Float">("ph.Float", "Float", z.number()),
};

type CatalogScalarFactories = {
  readonly [
    S in CatalogScalarDefinition as S["name"] extends PowerhouseScalarName
      ? BuilderName<S["name"]>
      : never
  ]: ScalarFactory<ScalarValue<S>, `ph.${BuilderName<S["name"]>}`>;
};

export const catalogScalarFactories = Object.fromEntries(
  documentModelScalars.map((definition) => {
    const builder = builderName(definition.name);
    return [
      builder,
      scalarFactory(
        `ph.${builder}`,
        definition.name,
        definition.schema,
        definition,
      ),
    ];
  }),
) as CatalogScalarFactories;

const modelScalarNames = new Set(
  documentModelScalars.map((definition) => definition.name),
);
export const hostOnlyScalars: ReadonlySet<string> = new Set(
  scalarCatalog
    .map((definition) => definition.name)
    .filter((name) => !modelScalarNames.has(name)),
);

type HostScalarFactories = {
  readonly [
    S in CatalogScalarDefinition as S["name"] extends PowerhouseScalarName
      ? never
      : S["name"]
  ]: ScalarFactory<ScalarValue<S>, `hostScalars.${S["name"]}`>;
};

/**
 * Field-use factories for the catalog scalars only the reactor
 * host declares, such as `hostScalars.JSONObject()`. A `Subgraph` class
 * may use them; a document model may not.
 */
export const hostScalarFactories = Object.freeze(
  Object.fromEntries(
    scalarCatalog
      .filter((definition) => hostOnlyScalars.has(definition.name))
      .map((definition) => [
        definition.name,
        scalarFactory(
          `hostScalars.${definition.name}`,
          definition.name,
          definition.schema,
          definition,
        ),
      ]),
  ),
) as HostScalarFactories;

function refuseHostOnlyScalar(name: string): never {
  return dslDiagnostics.fail({
    code: "PH-SCALAR-INTERNAL",
    definition: { kind: "scalar", key: name },
    path: [name],
    message: `${name} is internal to the reactor host. A document model cannot use it.`,
    received: name,
    repair:
      "Use ph.Unknown() for an unconstrained value, or ph.object(...) for a structured one.",
  });
}

export function refuseScalarFactory(name: string): never {
  if (hostOnlyScalars.has(name)) refuseHostOnlyScalar(name);
  return dslDiagnostics.fail({
    code: "PH-SCALAR-UNKNOWN",
    path: [name],
    message: `ph.${name} names no catalog scalar.`,
    expected: `a scalar factory: ${[...Object.keys(builtInScalarFactories), ...Object.keys(catalogScalarFactories).sort()].join(", ")}`,
    received: `ph.${name}`,
    repair: `Correct the factory name. A scalar of your own, made with defineScalar, is called without ph, as in ${name}().`,
  });
}
