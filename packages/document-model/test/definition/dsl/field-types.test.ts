import { emitDeclaration } from "./helpers/declaration-emit.js";
import { describe, expect, expectTypeOf, it } from "vitest";
import { z } from "zod";
import {
  isFieldDescriptor,
  isTypeDescriptor,
} from "@powerhousedao/shared/definition/dsl/descriptor-registry";
import { DefinitionError } from "@powerhousedao/shared/definition/kernel/diagnostics";
import { ph } from "@powerhousedao/shared/definition/dsl/field";
import { defineScalar } from "@powerhousedao/shared/definition/dsl/define-scalar";
import {
  type AnyFieldDescriptor,
  type AnyTypeDescriptor,
  type DefaultedOf,
  type FieldOptions,
  FIELD_USE_ROLE,
  type InputObjectOf,
  type InputOf,
  type Nullable,
  NAMED_TYPE_ROLE,
  type ObjectFields,
  type OutputObjectOf,
  type OutputOf,
  type RequiredOf,
  type ScalarDescriptor,
  type ScalarFieldOptions,
} from "@powerhousedao/shared/definition/dsl/types";

const InvoiceStatus = ph.enum("InvoiceStatus", {
  values: ["DRAFT", "ISSUED", "PAID"],
});
const LineItem = ph.object("InvoiceLineItem", {
  fields: {
    id: ph.OID({ required: true }),
    quantity: ph.Int({ required: true }),
    note: ph.String(),
  },
});

describe("the named-type / field-use split", () => {
  it("rejects the four declarations that one descriptor type let through", () => {
    const fields: ObjectFields = {
      // @ts-expect-error a named type in a field slot
      status: InvoiceStatus,
    };
    expect(Object.keys(fields)).toStrictEqual(["status"]);
    expectTypeOf(ph.union).parameter(1).toHaveProperty("members");
    expectTypeOf<
      Parameters<typeof ph.union>[1]["members"][number]
    >().not.toExtend<ReturnType<typeof ph.String>>();
    expectTypeOf(ph.ref).parameter(0).not.toExtend<ReturnType<typeof ph.ref>>();
    expectTypeOf(ph.list).parameter(0).not.toExtend<typeof LineItem>();
  });

  it("keeps the four correct declarations compiling", () => {
    const _statusField = ph.ref(InvoiceStatus, { required: true });
    const _lazy = ph.ref(() => LineItem);
    const _items = ph.list(ph.ref(LineItem, { required: true }), {
      required: true,
    });
    const Node = ph.union("Node", { members: [LineItem] });
    expectTypeOf<OutputOf<typeof _statusField>>().toEqualTypeOf<
      "DRAFT" | "ISSUED" | "PAID"
    >();
    expectTypeOf<OutputOf<typeof _lazy>>().toEqualTypeOf<
      | { id: string; quantity: number; note: string | null | undefined }
      | null
      | undefined
    >();
    expectTypeOf<OutputOf<typeof _items>>().toEqualTypeOf<
      readonly {
        id: string;
        quantity: number;
        note: string | null | undefined;
      }[]
    >();
    expect(Node.members).toStrictEqual([LineItem]);
  });

  it("makes required fields required input keys and nullable fields optional ones", () => {
    type Fields = typeof LineItem.fields;
    expectTypeOf<InputObjectOf<Fields>>().toEqualTypeOf<
      { id: string; quantity: number } & { note?: string | null | undefined }
    >();
    expectTypeOf<OutputObjectOf<Fields>>().toEqualTypeOf<{
      id: string;
      quantity: number;
      note: string | null | undefined;
    }>();
  });

  it("makes a defaulted input field an optional key, as the generated input type does", () => {
    const Cursor = ph.input("Cursor", { fields: { after: ph.String() } });
    const Paging = ph.input("Paging", {
      fields: {
        count: ph.Int({ required: true, defaultValue: 3 }),
        limit: ph.Int({ defaultValue: 3 }),
        size: ph.Int({ required: true }),
        tags: ph.list(ph.String({ required: true }), {
          required: true,
          defaultValue: [],
        }),
        status: ph.ref(InvoiceStatus, {
          required: true,
          defaultValue: "DRAFT",
        }),
        cursor: ph.ref(Cursor, { required: true, defaultValue: {} }),
      },
    });
    type PagingInput = InputOf<typeof Paging>;
    expectTypeOf<Omit<PagingInput, "cursor">>().toEqualTypeOf<{
      size: number;
      count?: number;
      limit?: number | null | undefined;
      tags?: readonly string[];
      status?: "DRAFT" | "ISSUED" | "PAID";
    }>();
    expectTypeOf<
      {
        [K in keyof PagingInput]-?: Partial<Pick<PagingInput, K>> extends Pick<
          PagingInput,
          K
        >
          ? K
          : never;
      }[keyof PagingInput]
    >().toEqualTypeOf<"count" | "limit" | "tags" | "status" | "cursor">();
    expect(
      [{ size: 1 }, { size: 1, tags: [], cursor: {} }].map(
        (value) => Paging.validator.safeParse(value).success,
      ),
    ).toStrictEqual([false, true]);
  });

  it("takes a default's presence from the options, not from their type", () => {
    const options: { readonly required: true; readonly defaultValue?: number } =
      { required: true };
    const Counted = ph.input("Counted", {
      fields: {
        count: ph.Int(options),
        tags: ph.list(ph.String(), options),
        status: ph.ref(InvoiceStatus, { required: true }),
      },
    });
    type CountedInput = InputOf<typeof Counted>;
    expectTypeOf<Pick<CountedInput, keyof CountedInput>>().toEqualTypeOf<{
      count: number;
      tags: readonly (string | null | undefined)[];
      status: "DRAFT" | "ISSUED" | "PAID";
    }>();
    expect(Counted.validator.safeParse({}).success).toBe(false);
  });

  it("keeps every call shape that compiled before defaults counted", () => {
    const flags = <T>(_field: T) =>
      ({}) as { required: RequiredOf<T>; defaulted: DefaultedOf<T> };
    const required = { required: true } as const;
    const annotated: FieldOptions<true> = { required: true };
    const conditional =
      Math.random() > 0.5
        ? { required: true as const, defaultValue: 1 }
        : { required: true as const };
    const everyBranchDefaulted =
      Math.random() > 0.5
        ? ({ required: true, defaultValue: 1 } as const)
        : ({ required: true, defaultValue: 2 } as const);
    const widened: number = 1;
    function wrapped<T extends FieldOptions<true>>(options: T) {
      return ph.Int(options);
    }
    function wrappedRequired<const R extends boolean>(
      options: FieldOptions<R>,
    ) {
      return ph.Int(options);
    }
    function wrappedString<const T extends ScalarFieldOptions>(options: T) {
      return ph.String(options);
    }
    expectTypeOf(flags(ph.Int())).toEqualTypeOf<{
      required: false;
      defaulted: false;
    }>();
    expectTypeOf(
      flags(ph.Int({ ...required, defaultValue: 1 })),
    ).toEqualTypeOf<{ required: true; defaulted: true }>();
    expectTypeOf(
      flags(ph.Int<true>({ required: true, defaultValue: 1 })),
    ).toEqualTypeOf<{ required: true; defaulted: false }>();
    expectTypeOf(flags(ph.Int<true>({ required: true }))).toEqualTypeOf<{
      required: true;
      defaulted: false;
    }>();
    expectTypeOf(flags(ph.Int({ defaultValue: widened }))).toEqualTypeOf<{
      required: false;
      defaulted: boolean;
    }>();
    expectTypeOf(flags(ph.Int(annotated))).toEqualTypeOf<{
      required: true;
      defaulted: boolean;
    }>();
    expectTypeOf(flags(ph.Int(conditional))).toEqualTypeOf<{
      required: true;
      defaulted: boolean;
    }>();
    expectTypeOf(flags(ph.Int(everyBranchDefaulted))).toEqualTypeOf<{
      required: true;
      defaulted: true;
    }>();
    expectTypeOf(flags(wrapped({ required: true }))).toEqualTypeOf<{
      required: true;
      defaulted: boolean;
    }>();
    expectTypeOf(flags(wrappedRequired({ required: true }))).toEqualTypeOf<{
      required: true;
      defaulted: boolean;
    }>();
    expectTypeOf(flags(wrappedString({ equals: "a" }))).toEqualTypeOf<{
      required: boolean;
      defaulted: boolean;
    }>();
    expectTypeOf(
      flags(ph.list(ph.String(), { required: true, defaultValue: [] })),
    ).toEqualTypeOf<{ required: true; defaulted: true }>();
    expectTypeOf(
      flags(ph.ref(InvoiceStatus, { defaultValue: "DRAFT" })),
    ).toEqualTypeOf<{ required: false; defaulted: true }>();
    expectTypeOf(
      flags(
        ph.ref<typeof InvoiceStatus, true>(InvoiceStatus, { required: true }),
      ),
    ).toEqualTypeOf<{ required: true; defaulted: false }>();
    expect(() =>
      // @ts-expect-error an option literal still rejects an unknown key
      ph.Int({ required: true, bogus: 1 }),
    ).toThrow();
  });

  it("calls through unions, return-type annotations, and generic signatures as before", () => {
    const Probe = defineScalar({
      name: "Probe",
      description: "A probe scalar.",
      schema: z.string(),
    });
    const coin = Math.random() > 0.5;
    const name: "Int" | "String" = coin ? "Int" : "String";
    const either = coin ? ph.String : ph.PHID;
    function throughUnion<const R extends boolean>(options: FieldOptions<R>) {
      return ph[name](options);
    }
    function annotatedReturn<const R extends boolean>(
      options: FieldOptions<R>,
    ): ScalarDescriptor<
      Nullable<number, R>,
      Nullable<number, R>,
      Nullable<number, R>,
      R
    > {
      return ph.Int(options);
    }
    const asFunction: <const R extends boolean = false>(
      options?: FieldOptions<R>,
    ) => ScalarDescriptor<
      Nullable<number, R>,
      Nullable<number, R>,
      Nullable<number, R>,
      R
    > = ph.Int;
    const fields = [
      ph[name](),
      ph[name]({ required: true }),
      ph[name]({ required: coin }),
      ph[name]({ required: coin, defaultValue: 1 }),
      ph[name]<true>({ required: true }),
      throughUnion({ required: true }),
      either(),
      either({ required: coin }),
      either<true>({ required: true }),
      annotatedReturn({ required: true }),
      asFunction(),
    ];
    const scalar: ReturnType<typeof ph.Int>[] = [
      ph.Int(),
      ph.Int({ required: true, defaultValue: 1 }),
    ];
    const list: ReturnType<typeof ph.list>[] = [
      ph.list(ph.String()),
      ph.list(ph.String(), { defaultValue: [] }),
    ];
    const reference: ReturnType<typeof ph.ref>[] = [
      ph.ref(InvoiceStatus),
      ph.ref(InvoiceStatus, { defaultValue: "DRAFT" }),
    ];
    const packaged: ReturnType<typeof Probe>[] = [
      Probe(),
      Probe({ defaultValue: "x" }),
    ];
    const satisfied = ph.Int({ defaultValue: 1 }) satisfies ReturnType<
      typeof ph.Int
    >;
    expect(
      [...fields, ...scalar, ...list, ...reference, ...packaged, satisfied].map(
        (field) => field.kind,
      ),
    ).toStrictEqual([
      ...Array<string>(13).fill("scalar"),
      "list",
      "list",
      "ref",
      "ref",
      "scalar",
      "scalar",
      "scalar",
    ]);
  });
});

describe("role literals", () => {
  it("are the exact repair-carrying strings", () => {
    expect(FIELD_USE_ROLE).toBe("field use");
    expect(NAMED_TYPE_ROLE).toBe(
      "named type; wrap it with ph.ref(Type) to use it as a field",
    );
    expect(ph.String().role).toBe("field use");
    expect(ph.list(ph.String()).role).toBe("field use");
    expect(ph.ref(LineItem).role).toBe("field use");
    expect(InvoiceStatus.role).toBe(
      "named type; wrap it with ph.ref(Type) to use it as a field",
    );
    expect(LineItem.role).toBe(
      "named type; wrap it with ph.ref(Type) to use it as a field",
    );
    expect(ph.OID.role).toBe(
      "field-use factory; call it, as ph.OID({ required: true })",
    );
    expect(ph.Money.role).toBe(
      "field-use factory; call it, as ph.Money({ required: true })",
    );
  });
});

describe("descriptor registry", () => {
  it("rejects a hand-forged object that copies the role string", () => {
    const forgedField = {
      ...ph.String(),
      role: "field use",
    } as unknown as AnyFieldDescriptor;
    const forgedType = {
      ...InvoiceStatus,
      role: NAMED_TYPE_ROLE,
    } as unknown as AnyTypeDescriptor;
    expect(isFieldDescriptor(forgedField)).toBe(false);
    expect(isTypeDescriptor(forgedType)).toBe(false);
    expect(isFieldDescriptor(ph.String())).toBe(true);
    expect(isTypeDescriptor(InvoiceStatus)).toBe(true);
    let caught: unknown;
    try {
      ph.object("Forged", { fields: { a: forgedField } });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(DefinitionError);
    expect((caught as DefinitionError).diagnostics[0]).toMatchObject({
      code: "PH-DEF-FIELD-INVALID",
      path: ["options", "fields", "a"],
    });
  });
});

describe("declaration files", () => {
  it("write a nested type once for each field that uses it", () => {
    // Six levels, each using the next one twice: 2^5 copies of the deepest
    // fields. Writing each level more than once per use exceeds what
    // TypeScript serializes (TS7056).
    const depth = 6;
    const levels = Array.from(
      { length: depth },
      (_, index) => depth - 1 - index,
    )
      .map((level) => {
        const strings = Array.from(
          { length: 10 },
          (_, field) => `l${level}f${field}: ph.String(),`,
        ).join(" ");
        const next =
          level + 1 < depth
            ? ` child: ph.ref(Level${level + 1}), children: ph.list(ph.ref(Level${level + 1}, { required: true })),`
            : "";
        return `const Level${level} = ph.object("Level${level}", { fields: { ${strings}${next} } });`;
      })
      .join("\n");
    const source = [
      'import { ph } from "@powerhousedao/shared/definition/dsl/field";',
      levels,
      "export const Root = Level0;",
    ].join("\n");
    const { declaration, diagnostics } = emitDeclaration(source);
    expect(diagnostics).toStrictEqual([]);
    expect(declaration.match(/l5f0:/g)).toHaveLength(2 ** (depth - 1));
  });
});

describe("type instantiation budget", () => {
  it("typechecks a 300-field object and records its instantiation count", () => {
    const fields = Array.from({ length: 300 }, (_, index) => {
      const use =
        index % 3 === 0
          ? "ph.String({ required: true })"
          : index % 3 === 1
            ? "ph.list(ph.ref(() => LineItem))"
            : "ph.ref(InvoiceStatus, { required: true })";
      return `  f${index}: ${use},`;
    }).join("\n");
    const source = [
      'import { ph } from "@powerhousedao/shared/definition/dsl/field";',
      'const InvoiceStatus = ph.enum("InvoiceStatus", { values: ["A", "B"] });',
      'const LineItem = ph.object("LineItem", { fields: { id: ph.OID({ required: true }) } });',
      'export const Big = ph.object("Big", { fields: {',
      fields,
      "} });",
      "export type BigOutput = typeof Big.fields;",
    ].join("\n");
    const { diagnostics, instantiations: count } = emitDeclaration(source);
    expect(diagnostics).toStrictEqual([]);
    console.info(`type instantiations for a 300-field object: ${count}`);
    expect(count).toBeGreaterThan(0);
  });
});
