import type {
  DefinitionDiagnostic,
  PowerhouseScalarName,
} from "@powerhousedao/shared/document-model";
import { describe, expect, expectTypeOf, it } from "vitest";
import { z } from "zod";
import { ph } from "@powerhousedao/shared/definition/dsl/field";
import {
  defineDocumentModel,
  hostScalars,
  materialize,
} from "@powerhousedao/shared/definition";
import type { OutputOf } from "@powerhousedao/shared/definition/dsl/types";
import { DefinitionError } from "@powerhousedao/shared/definition/kernel/diagnostics";
import {
  documentModelScalars,
  getCatalogScalar,
} from "@powerhousedao/shared/scalars/catalog";
import { defineScalar } from "@powerhousedao/shared/definition/dsl/define-scalar";

function rejection(action: () => unknown): DefinitionDiagnostic {
  try {
    action();
  } catch (error) {
    if (error instanceof DefinitionError) {
      expect(error.diagnostics).toHaveLength(1);
      return error.diagnostics[0];
    }
    throw error;
  }
  throw new Error("expected a definition rejection");
}

const PhoneNumber = defineScalar({
  name: "PhoneNumber",
  description: "An E.164 phone number.",
  schema: z.string().regex(/^\+[1-9]\d{1,14}$/),
});

const Point = defineScalar({
  name: "Point",
  schema: z.object({ x: z.number(), y: z.number() }),
});

describe("catalog scalar factories", () => {
  it("offer one builder per scalar a document model may use", () => {
    const builders: Record<PowerhouseScalarName, string> = {
      PHID: "PHID",
      OID: "OID",
      OLabel: "OLabel",
      Currency: "Currency",
      EmailAddress: "EmailAddress",
      EthereumAddress: "EthereumAddress",
      URL: "URL",
      Date: "Date",
      DateTime: "DateTime",
      Amount_Money: "Money",
      Amount_Percentage: "Percentage",
      Amount_Tokens: "Tokens",
      Amount: "Amount",
      Amount_Fiat: "AmountFiat",
      Amount_Crypto: "AmountCrypto",
      Amount_Currency: "AmountCurrency",
      Address: "Address",
      AttachmentRef: "AttachmentRef",
      Unknown: "Unknown",
      Upload: "Upload",
    };
    expect(
      documentModelScalars.map((definition) => definition.name).sort(),
    ).toStrictEqual(Object.keys(builders).sort());
    for (const [name, builder] of Object.entries(builders)) {
      const field = (ph as unknown as Record<string, () => unknown>)[
        builder
      ]() as ReturnType<typeof ph.PHID>;
      expect(field.scalarName, builder).toBe(name);
      expect(field.definition, builder).toBe(getCatalogScalar(name));
      expect(field.baseValidator, builder).toBe(getCatalogScalar(name)?.schema);
    }
  });

  it("type each field with the catalog value type", () => {
    expectTypeOf<
      OutputOf<ReturnType<typeof ph.PHID<true>>>
    >().toEqualTypeOf<string>();
    expectTypeOf<
      OutputOf<ReturnType<typeof ph.Money<true>>>
    >().toEqualTypeOf<number>();
    expectTypeOf<OutputOf<ReturnType<typeof ph.Amount<true>>>>().toEqualTypeOf<{
      unit?: string | undefined;
      value: number;
    }>();
    expectTypeOf<OutputOf<ReturnType<typeof ph.Money>>>().toEqualTypeOf<
      number | null | undefined
    >();
    // The examples are strings; the catalog's template literal types survive them.
    expectTypeOf<
      OutputOf<ReturnType<typeof ph.AttachmentRef<true>>>
    >().toEqualTypeOf<`attachment://v${number}:${string}`>();
    expectTypeOf<
      OutputOf<ReturnType<typeof ph.Address<true>>>
    >().toEqualTypeOf<`${string}:0x${string}`>();
  });

  it("validate with the catalog schema", () => {
    const amount = ph.Amount({ required: true });
    expect(amount.validator.safeParse({ unit: "USD", value: 1 }).success).toBe(
      true,
    );
    expect(amount.validator.safeParse({ unit: "USD" }).success).toBe(false);
    expect(ph.DateTime().validator.safeParse("yesterday").success).toBe(false);
    expect(ph.DateTime().validator.safeParse(null).success).toBe(true);
  });

  it("name the call they expect when used as a field without being called", () => {
    expect(ph.Money.role).toBe(
      "field-use factory; call it, as ph.Money({ required: true })",
    );
    expect(
      rejection(() =>
        ph.object("Wallet", { fields: { balance: ph.Money as never } }),
      ),
    ).toMatchObject({
      code: "PH-SCALAR-FACTORY-AS-FIELD",
      path: ["options", "fields", "balance"],
      repair: "ph.Money({ required: true })",
    });
  });
});

describe("a custom scalar", () => {
  it("makes a field that carries its definition", () => {
    const field = PhoneNumber({
      required: true,
      description: "Where to call.",
    });
    expect(field.kind).toBe("scalar");
    expect(field.scalarName).toBe("PhoneNumber");
    expect(field.definition).toBe(PhoneNumber);
    expect(field.identity).toStrictEqual({
      kind: "scalar",
      name: "PhoneNumber",
      required: true,
    });
    expect(field.presentation.description).toBe("Where to call.");
    expect(field.validator.safeParse("+15550100").success).toBe(true);
    expect(field.validator.safeParse("555").success).toBe(false);
    expect(field.validator.safeParse(null).success).toBe(false);
    expect(PhoneNumber().validator.safeParse(null).success).toBe(true);
    expectTypeOf<OutputOf<typeof field>>().toEqualTypeOf<string>();
    const point = Point();
    expectTypeOf<OutputOf<typeof point>>().toEqualTypeOf<
      { x: number; y: number } | null | undefined
    >();
  });

  it("carries equals only with a string schema", () => {
    expect(
      PhoneNumber({ equals: "\\+1.*" }).validator.safeParse("+445550100")
        .success,
    ).toBe(false);
    expect(rejection(() => Point({ equals: "x" } as never))).toMatchObject({
      code: "PH-DEF-FIELD-OPTION-UNSUPPORTED",
      path: ["options", "equals"],
      received: "Point",
    });
  });

  it("takes the options of a built-in scalar only", () => {
    const options = { requird: true };
    const refused = rejection(() => ph.String(options as never));
    expect(refused.code).toBe("PH-DEF-FIELD-OPTION-UNSUPPORTED");
    expect(
      rejection(() =>
        // @ts-expect-error no field takes this option
        PhoneNumber(options),
      ),
    ).toStrictEqual(refused);
  });

  it.each([
    [
      "a field",
      (scalar: never) => ph.object("Contact", { fields: { phone: scalar } }),
      ["options", "fields", "phone"],
    ],
    ["a list item", (scalar: never) => ph.list(scalar), ["item"]],
  ])("is refused as %s until it is called", (_, use, path) => {
    expect(rejection(() => use(PhoneNumber as never))).toStrictEqual({
      code: "PH-SCALAR-FACTORY-AS-FIELD",
      severity: "error",
      phase: "definition",
      path,
      message: "A scalar factory was used as a field without being called.",
      expected: "field use",
      received:
        "field-use factory; call it, as PhoneNumber({ required: true })",
      repair: "PhoneNumber({ required: true })",
    });
  });

  it("is refused by ph.ref at once, as a built-in scalar is", () => {
    expect(rejection(() => ph.ref(PhoneNumber as never))).toMatchObject({
      code: "PH-DEF-REFERENCE-TARGET-INVALID",
      received: "scalar factory",
      repair:
        "Call the scalar instead of wrapping it in ph.ref, as in PhoneNumber({ required: true }).",
    });
    expect(rejection(() => ph.ref(ph.String as never))).toMatchObject({
      code: "PH-DEF-REFERENCE-TARGET-INVALID",
      repair:
        "Call the scalar instead of wrapping it in ph.ref, as in ph.String({ required: true }).",
    });
  });
});

describe("a scalar ph does not offer", () => {
  it("offers host-only scalars as hostScalars, which a document model refuses", () => {
    const field = hostScalars.JSONObject({ required: true });
    expect(field.scalarName).toBe("JSONObject");
    const context = defineDocumentModel({
      id: "test/host-scalar",
      name: "HostScalar",
      description: "",
      extension: "test",
      version: 1,
      author: { name: "Test" },
      scopes: {
        global: {
          schema: ph.object("HostScalarState", { fields: { meta: field } }),
          initialValue: { meta: {} },
        },
        local: { schema: null, initialValue: {} },
      },
    });
    expect(
      rejection(() => materialize(context.version({ modules: [] }))),
    ).toMatchObject({
      code: "PH-SCALAR-INTERNAL",
      definition: { kind: "scalar", key: "JSONObject" },
      message:
        "JSONObject is internal to the reactor host. A document model cannot use it.",
    });
  });

  it("refuses a misspelled scalar factory when it is read", () => {
    const factories = ph as unknown as Record<string, unknown>;
    expect(rejection(() => factories.EmailAdress)).toMatchObject({
      code: "PH-SCALAR-UNKNOWN",
      severity: "error",
      phase: "definition",
      path: ["EmailAdress"],
      message: "ph.EmailAdress names no catalog scalar.",
      received: "ph.EmailAdress",
      repair:
        "Correct the factory name. A scalar of your own, made with defineScalar, is called without ph, as in EmailAdress().",
    });
    expect(rejection(() => factories.EmailAdress).expected).toContain(
      " EmailAddress, ",
    );
  });

  it("refuses a host-only scalar factory as the reactor host's own", () => {
    const factories = ph as unknown as Record<string, unknown>;
    expect(rejection(() => factories.JSONObject)).toStrictEqual({
      code: "PH-SCALAR-INTERNAL",
      severity: "error",
      phase: "definition",
      definition: { kind: "scalar", key: "JSONObject" },
      path: ["JSONObject"],
      message:
        "JSONObject is internal to the reactor host. A document model cannot use it.",
      received: "JSONObject",
      repair:
        "Use ph.Unknown() for an unconstrained value, or ph.object(...) for a structured one.",
    });
  });

  it("leaves other unknown keys and symbols undefined", () => {
    const factories = ph as unknown as Record<PropertyKey, unknown>;
    expect(factories.then).toBeUndefined();
    expect(factories[Symbol.iterator]).toBeUndefined();
  });
});
