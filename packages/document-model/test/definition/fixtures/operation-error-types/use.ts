// Type cases for ph.error. Every @ts-expect-error line is a must-fail case:
// if it compiles, the directive itself is reported (TS2578).
import {
  defineDocumentModel,
  type ErrorCodeOf,
  type ErrorListing,
  type OperationError,
  type OperationErrorClass,
  type OperationErrorReport,
  ph,
} from "document-model";
import type * as errors from "./consumer.js";
import { ItemExists, ItemNotFound, type LegacyItemError } from "./consumer.js";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
declare function same<_Check extends true>(): void;
declare const flag: boolean;
declare const someString: string;

// Codes: derived, explicit, and the widening path.
same<Equal<typeof ItemNotFound.errorCode, "ITEM_NOT_FOUND">>();
same<Equal<typeof ItemExists.errorCode, "DUPLICATE_ITEM">>();
const Suffixed = ph.error("ItemNotFoundError");
same<Equal<typeof Suffixed.errorCode, "ITEM_NOT_FOUND_ERROR">>();
const Digits = ph.error("Item2Found");
same<Equal<typeof Digits.errorCode, "ITEM2_FOUND">>();
const Described = ph.error("Described", { description: "d", template: "t" });
same<Equal<typeof Described.errorCode, "DESCRIBED">>();

const Wide = ph.error("Wide", { code: someString });
same<Equal<typeof Wide.errorCode, string>>();
function withOptionalCode<const N extends string>(name: N, code?: string) {
  return ph.error(name, { code, description: "d" });
}
same<Equal<ReturnType<typeof withOptionalCode<"X">>["errorCode"], string>>();
const Conditional = ph.error("Conditional", {
  code: flag ? "CONDITIONAL_CODE" : undefined,
});
same<Equal<typeof Conditional.errorCode, string>>();
const wrap = (...args: Parameters<typeof ph.error>) => ph.error(...args);
const Wrapped = wrap("Wrapped");
same<Equal<typeof Wrapped.errorCode, string>>();
const partial: { description?: string; code?: "PARTIAL_CODE" } = {};
const Spread = ph.error("Spread", { ...partial });
same<Equal<typeof Spread.errorCode, string>>();
const CODES = { missing: "ITEM_MISSING" } as const;
const FromTable = ph.error("FromTable", { code: CODES.missing });
same<Equal<typeof FromTable.errorCode, "ITEM_MISSING">>();
enum Code {
  Missing = "ENUM_MISSING",
}
const FromEnum = ph.error("FromEnum", { code: Code.Missing });
same<Equal<typeof FromEnum.errorCode, Code.Missing>>();
const PREFIX = "BILLING";
const Templated = ph.error("Templated", { code: `${PREFIX}_ITEM_NOT_FOUND` });
same<Equal<typeof Templated.errorCode, "BILLING_ITEM_NOT_FOUND">>();
const WideName = ph.error(someString);
same<Equal<typeof WideName, OperationErrorClass<string, string>>>();

// Must fail: a literal code that is not SCREAMING_SNAKE_CASE.
// @ts-expect-error the name as its own code
ph.error("ItemNotFound", { code: "ItemNotFound" });
// @ts-expect-error lower case
ph.error("ItemNotFound", { code: "item_not_found" });
// @ts-expect-error empty
ph.error("ItemNotFound", { code: "" });
// @ts-expect-error leading digit
ph.error("ItemNotFound", { code: "404_NOT_FOUND" });
// @ts-expect-error leading underscore
ph.error("ItemNotFound", { code: "_ITEM" });
// @ts-expect-error trailing underscore
ph.error("ItemNotFound", { code: "ITEM_" });
// @ts-expect-error double underscore
ph.error("ItemNotFound", { code: "ITEM__NOT_FOUND" });
// @ts-expect-error hyphen
ph.error("ItemNotFound", { code: "ITEM-NOT-FOUND" });
// @ts-expect-error surrounding whitespace
ph.error("ItemNotFound", { code: " ITEM_NOT_FOUND" });
// @ts-expect-error dot
ph.error("ItemNotFound", { code: "ITEM.NOT_FOUND" });
// @ts-expect-error non-ASCII
ph.error("ItemNotFound", { code: "ÍTEM_NOT_FOUND" });
declare const unionCode: "ITEM_NOT_FOUND" | "bad";
// @ts-expect-error a union with one bad member
ph.error("ItemNotFound", { code: unionCode });
// @ts-expect-error a conditional with one bad branch
ph.error("ItemNotFound", { code: flag ? "ITEM_NOT_FOUND" : "bad" });
// @ts-expect-error a bad code that may be undefined
ph.error("ItemNotFound", { code: flag ? "bad" : undefined });
// @ts-expect-error null is not a code
ph.error("ItemNotFound", { code: null });
// @ts-expect-error an unknown option
ph.error("ItemNotFound", { name: "Other" });
// @ts-expect-error the derived literal is not the name
same<Equal<typeof ItemNotFound.errorCode, "ItemNotFound">>();
// @ts-expect-error the derived literal is not string
same<Equal<typeof ItemNotFound.errorCode, string>>();

// Instances.
const thrown = new ItemNotFound("No item", { cause: new Error("db") });
same<Equal<typeof thrown.name, "ItemNotFound">>();
same<Equal<typeof thrown.extensions.code, "ITEM_NOT_FOUND">>();
same<Equal<typeof thrown.extensions.errorName, "ItemNotFound">>();
thrown.extensions = { http: { status: 404 } };
thrown.extensions.documentId = "d1";
const asError: OperationError<"ItemNotFound", "ITEM_NOT_FOUND"> = thrown;
void asError;
// @ts-expect-error a message is a string
new ItemNotFound(42);
// @ts-expect-error the static code is read-only
ItemNotFound.errorCode = "ITEM_NOT_FOUND";
// @ts-expect-error describe takes a string
ItemNotFound.describe(1);
// oxlint-disable-next-line typescript/unbound-method -- a detached call is the case under test
const detachedDescribe = ItemNotFound.describe;
// @ts-expect-error describe needs its class as this
detachedDescribe("Detached.");

// is() narrowing, in the order the runtime reads a value.
declare const unknownValue: unknown;
if (ItemNotFound.is(unknownValue)) {
  same<
    Equal<
      typeof unknownValue,
      OperationErrorReport<"ItemNotFound", "ITEM_NOT_FOUND">
    >
  >();
}
declare const caught: Error;
if (ItemNotFound.is(caught)) {
  // @ts-expect-error an Error may have matched through any carrier
  void caught.errorCode;
}
declare const row: { readonly errorCode?: string; readonly errorName?: string };
if (ItemNotFound.is(row)) {
  same<Equal<typeof row.errorCode, "ITEM_NOT_FOUND">>();
}
declare const outcome:
  | { readonly kind: "applied" }
  | {
      readonly kind: "reducer-error";
      readonly code?: string;
      readonly name?: string;
    }
  | { readonly kind: "denied"; readonly reason: string };
if (ItemNotFound.is(outcome)) {
  same<Equal<typeof outcome.kind, "reducer-error">>();
  same<Equal<typeof outcome.code, "ITEM_NOT_FOUND">>();
}
declare const graphQLError: {
  readonly message: string;
  readonly extensions: { readonly [key: string]: unknown };
};
if (ItemNotFound.is(graphQLError)) {
  same<Equal<typeof graphQLError.extensions.code, "ITEM_NOT_FOUND">>();
  same<Equal<typeof graphQLError.extensions.errorName, "ItemNotFound">>();
}
declare const instance: OperationError;
if (ItemNotFound.is(instance)) {
  same<Equal<typeof instance.errorCode, "ITEM_NOT_FOUND">>();
}
declare const otherInstance: InstanceType<typeof ItemExists>;
if (ItemNotFound.is(otherInstance)) {
  same<Equal<typeof otherInstance, never>>();
}
const matchingRows = [row].filter(ItemNotFound.is);
same<Equal<(typeof matchingRows)[number]["errorCode"], "ITEM_NOT_FOUND">>();

// ErrorCodeOf: a class, a list, a listing, and one namespace level.
same<Equal<ErrorCodeOf<typeof ItemNotFound>, "ITEM_NOT_FOUND">>();
same<
  Equal<
    ErrorCodeOf<
      [typeof ItemExists, ErrorListing<"ItemNotFound", "ITEM_NOT_FOUND">]
    >,
    "DUPLICATE_ITEM" | "ITEM_NOT_FOUND"
  >
>();
same<
  Equal<
    ErrorCodeOf<typeof errors>,
    "ITEM_NOT_FOUND" | "DUPLICATE_ITEM" | "LEGACY_ITEM"
  >
>();
same<Equal<ErrorCodeOf<typeof LegacyItemError>, "LEGACY_ITEM">>();

// The errors list of an operation.
const model = defineDocumentModel({
  id: "use/items",
  name: "UseItems",
  description: "",
  extension: "use",
  version: 1,
  author: { name: "Consumer" },
  scopes: {
    global: {
      schema: ph.object("UseItemsState", {
        fields: { count: ph.Int({ required: true }) },
      }),
      initialValue: { count: 0 },
    },
  },
});
const input = ph.input({ fields: {} });
model.module("items", {
  operations: ({ global }) => ({
    listed: global({
      input,
      errors: [ItemNotFound.describe("Listed."), ItemExists],
      reduce(_state, _input, { errors: classes }) {
        same<Equal<typeof classes.ItemNotFound, typeof ItemNotFound>>();
        same<Equal<typeof classes.ItemExists, typeof ItemExists>>();
        // @ts-expect-error an error the operation does not list
        void classes.Unlisted;
      },
    }),
    record: global({
      input: ph.input({ fields: { by: ph.Int({ required: true }) } }),
      // @ts-expect-error errors is a list, not a record
      errors: { LimitReached: { code: "LIMIT" } },
      reduce(state, { by }, { errors: classes }) {
        same<Equal<typeof by, number>>();
        state.count += by;
        // @ts-expect-error a record declares no class
        void classes.LimitReached;
      },
    }),
    // @ts-expect-error errors is a list, not an empty record
    emptyRecord: global({ input, errors: {}, reduce() {} }),
    // @ts-expect-error errors is a list, not one class
    oneClass: global({ input, errors: ItemNotFound, reduce() {} }),
    // A name typed string is left to the load diagnostic.
    wide: global({ input, errors: [WideName, WideName], reduce() {} }),
    withWide: global({
      input,
      errors: [ItemNotFound, WideName],
      reduce(_state, _input, { errors: classes }) {
        same<Equal<typeof classes.ItemNotFound, typeof ItemNotFound>>();
        // @ts-expect-error a class named by a string has no key
        void classes.ItemNotFund;
      },
    }),
    // @ts-expect-error one error listed twice
    twice: global({ input, errors: [ItemNotFound, ItemNotFound], reduce() {} }),
    describedTwice: global({
      input,
      // @ts-expect-error one error listed twice, once described
      errors: [ItemNotFound, ItemNotFound.describe("Again.")],
      reduce() {},
    }),
    handWritten: global({
      input,
      // @ts-expect-error a listing is made by describe()
      errors: [{ error: ItemNotFound, description: "Hand-written." }],
      reduce() {},
    }),
  }),
});
