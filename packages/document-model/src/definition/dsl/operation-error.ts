import { describeReceived } from "../kernel/diagnostics.js";
import { isAuthoredSchemaName } from "../kernel/primitives.js";
import { dslDiagnostics } from "./diagnostic-codes.js";
import { snapshotDescriptorOptions, stringOption } from "./field-options.js";
import {
  registerErrorListing,
  registerOperationError,
} from "./operation-error-registry.js";

type Upper =
  | "A"
  | "B"
  | "C"
  | "D"
  | "E"
  | "F"
  | "G"
  | "H"
  | "I"
  | "J"
  | "K"
  | "L"
  | "M"
  | "N"
  | "O"
  | "P"
  | "Q"
  | "R"
  | "S"
  | "T"
  | "U"
  | "V"
  | "W"
  | "X"
  | "Y"
  | "Z";
type Digit = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9";

/** The code `ph.error` derives from a name: `ItemNotFound` is `ITEM_NOT_FOUND`. */
export type ConstantCase<N extends string> = string extends N
  ? string
  : N extends `${infer Head}${infer Tail}`
    ? ConstantCaseTail<Tail, Uppercase<Head>>
    : N;
type ConstantCaseTail<
  N extends string,
  TCode extends string,
> = N extends `${infer Head}${infer Tail}`
  ? ConstantCaseTail<
      Tail,
      Head extends Upper ? `${TCode}_${Head}` : `${TCode}${Uppercase<Head>}`
    >
  : TCode;

type IsScreamingSnakeCase<
  C extends string,
  TAfter extends "start" | "word" | "underscore" = "start",
> = C extends `${infer Head}${infer Tail}`
  ? Head extends Upper
    ? IsScreamingSnakeCase<Tail, "word">
    : Head extends Digit
      ? TAfter extends "start"
        ? false
        : IsScreamingSnakeCase<Tail, "word">
      : Head extends "_"
        ? TAfter extends "word"
          ? IsScreamingSnakeCase<Tail, "underscore">
          : false
        : false
  : TAfter extends "word"
    ? true
    : false;

type CodeFormat =
  "An error code is SCREAMING_SNAKE_CASE, such as ITEM_NOT_FOUND";

/** A literal code that is not SCREAMING_SNAKE_CASE fails to compile. */
export type ErrorCode<C extends string> = string extends C
  ? C
  : IsScreamingSnakeCase<C> extends true
    ? C
    : CodeFormat;

type EveryLiteralConforms<C> = C extends string
  ? IsScreamingSnakeCase<C> extends true
    ? true
    : false
  : true;

// A code typed `string`, or one that may be undefined, compiles; `ph.error`
// checks it when it runs. Its literal members still have to conform.
type WidenedCode<C extends string | undefined> =
  string extends Exclude<C, undefined>
    ? C
    : false extends EveryLiteralConforms<C>
      ? CodeFormat
      : C;

/** The fields GraphQL copies from a thrown operation error into the error it sends. */
export type OperationErrorExtensions<
  N extends string = string,
  C extends string = string,
> = { readonly code: C; readonly errorName: N } & Record<string, unknown>;

/** An instance of a `ph.error` class. */
export interface OperationError<
  N extends string = string,
  C extends string = string,
> extends Error {
  readonly name: N;
  readonly errorCode: C;
  /**
   * Created on first access, per instance. Assigning merges the given fields
   * and keeps `code` and `errorName`.
   */
  get extensions(): OperationErrorExtensions<N, C>;
  set extensions(fields: Readonly<Record<string, unknown>>);
}

/**
 * The values that report an operation error: a thrown instance or an
 * operation row, a job outcome, and a GraphQL error.
 */
export type OperationErrorReport<
  N extends string = string,
  C extends string = string,
> =
  | { readonly errorCode: C }
  | { readonly kind: "reducer-error"; readonly code: C }
  | { readonly extensions: { readonly code: C; readonly errorName: N } };

type ThrownReport<C extends string> = { readonly errorCode: C };
type OutcomeReport<C extends string> = {
  readonly kind: "reducer-error";
  readonly code: C;
};
type GraphQLReport<N extends string, C extends string> = {
  readonly extensions: { readonly code: C; readonly errorName: N };
};

// `is` reads the first carrier a value has, in this order: errorCode, a
// reducer-error kind, extensions. Narrowing follows the same order.
type MatchedMember<T, N extends string, C extends string> = T extends {
  readonly errorCode: NonNullable<unknown>;
}
  ? ThrownReport<C>
  : [Extract<keyof T, "errorCode" | "kind" | "extensions">] extends [never]
    ? OperationErrorReport<N, C>
    :
        | ("errorCode" extends keyof T ? ThrownReport<C> : never)
        | (T extends { readonly kind?: infer K }
            ? "kind" extends keyof T
              ? "reducer-error" extends K
                ? OutcomeReport<C>
                : never
              : never
            : never)
        | ("extensions" extends keyof T ? GraphQLReport<N, C> : never);

type Matched<T, N extends string, C extends string> = unknown extends T
  ? OperationErrorReport<N, C>
  : T extends unknown
    ? MatchedMember<T, N, C>
    : never;

declare const errorListingBrand: unique symbol;

/** One operation's listing of an error with its own wording; made by `describe`. */
export interface ErrorListing<
  N extends string = string,
  C extends string = string,
> {
  readonly error: OperationErrorClass<N, C>;
  readonly description: string;
  readonly [errorListingBrand]: true;
}

/** A class made by `ph.error`. */
export interface OperationErrorClass<
  N extends string = string,
  C extends string = string,
> {
  new (message?: string, options?: ErrorOptions): OperationError<N, C>;
  readonly prototype: OperationError<N, C>;
  readonly errorCode: C;
  /**
   * Whether `value` reports this error: a thrown instance or an operation row
   * (`errorCode`, `errorName`), a job outcome (`kind: "reducer-error"`, `code`,
   * `name`), or a GraphQL error (`extensions.code`, `extensions.errorName`).
   * The code must match, and so must the name when the value carries one; a
   * thrown instance's name is read as the base reducer records it. It never
   * uses `instanceof`, so values from other workers and package
   * copies match.
   */
  is<T>(this: void, value: T): value is T & Matched<T, N, C>;
  /** Lists this error in one operation with wording for that operation. */
  describe(
    this: OperationErrorClass<N, C>,
    description: string,
  ): ErrorListing<N, C>;
}

/** An entry of an operation's `errors` list. */
export type OperationErrorEntry =
  | OperationErrorClass<any, any>
  | ErrorListing<any, any>;

type EntryClass<E> = E extends { readonly error: infer TClass } ? TClass : E;
type EntryCode<E> =
  EntryClass<E> extends OperationErrorClass<any, infer C> ? C : never;
type EntryName<E> =
  EntryClass<E> extends OperationErrorClass<infer N, any> ? N : never;

/**
 * The codes of a `ph.error` class, a list of them, or a module namespace such
 * as `typeof import("./errors.js")`. Other exports are ignored, and nested
 * objects are not searched.
 */
export type ErrorCodeOf<T> = T extends readonly unknown[]
  ? EntryCode<T[number]>
  : T extends OperationErrorEntry
    ? EntryCode<T>
    : T extends object
      ? { [K in keyof T]: EntryCode<T[K]> }[keyof T]
      : never;

type DuplicateName<
  T extends readonly unknown[],
  TSeen = never,
> = T extends readonly [infer Head, ...infer Rest]
  ? string extends EntryName<Head>
    ? DuplicateName<Rest, TSeen>
    : EntryName<Head> extends TSeen
      ? EntryName<Head>
      : DuplicateName<Rest, TSeen | EntryName<Head>>
  : never;

/** Refuses a list that names one error twice; names typed `string` are skipped. */
export type UniqueErrorNames<T extends readonly unknown[]> = [
  DuplicateName<T>,
] extends [never]
  ? unknown
  : { readonly "lists one error name twice": DuplicateName<T> };

/**
 * `ctx.errors` of an operation: each listed class under its name. A class
 * whose name is typed `string` has no key; import it to throw it.
 */
export type ListedErrorClasses<T extends readonly unknown[]> = {
  readonly [
    E in T[number] as string extends EntryName<E> ? never : EntryName<E>
  ]: EntryClass<E>;
};

type ErrorDetails = {
  readonly description?: string;
  readonly template?: string;
};

const ERROR_OPTION_KEYS = ["code", "description", "template"];

const RESERVED_NAMES = new Set([
  "Error",
  "Object",
  "AggregateError",
  "EvalError",
  "RangeError",
  "ReferenceError",
  "SuppressedError",
  "SyntaxError",
  "TypeError",
]);

const SCREAMING_SNAKE_CASE = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/;

/** Whether `code` has the form `ph.error` requires, such as `ITEM_NOT_FOUND`. */
export function isScreamingSnakeCase(code: string): boolean {
  return SCREAMING_SNAKE_CASE.test(code);
}

/** The code `ph.error` derives from a name: `ItemNotFound` is `ITEM_NOT_FOUND`. */
export function deriveErrorCode(name: string): string {
  return name.replace(/(?!^)[A-Z]/g, "_$&").toUpperCase();
}

// change-case's pascalCase for ASCII text: the same word splits and re-casing.
// Only the naming layer may import change-case, and it sits above dsl.
function pascalCase(text: string): string {
  return text
    .replace(/([a-z0-9])([A-Z])/g, "$1\0$2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1\0$2")
    .split(/[^A-Za-z0-9]+/)
    .filter((word) => word !== "")
    .map(
      (word, index) =>
        (index > 0 && /^[0-9]/.test(word)
          ? `_${word[0]}`
          : word[0].toUpperCase()) + word.slice(1).toLowerCase(),
    )
    .join("");
}

function errorName(value: unknown): string {
  const path = ["name"];
  if (!isAuthoredSchemaName(value) || pascalCase(value) !== value) {
    return dslDiagnostics.fail({
      code: "PH-DEF-NAME-INVALID",
      path,
      message:
        "An error name must be a GraphQL name in PascalCase, because it names the error class and every stored error.",
      expected: "a PascalCase name such as ItemNotFound",
      received: typeof value === "string" ? value : describeReceived(value),
      repair:
        typeof value === "string" &&
        /^[\x20-\x7e]*$/.test(value) &&
        isAuthoredSchemaName(pascalCase(value)) &&
        !RESERVED_NAMES.has(pascalCase(value))
          ? `Rename the error to ${JSON.stringify(pascalCase(value))}.`
          : "Use letters and digits only, starting with an uppercase letter.",
    });
  }
  if (RESERVED_NAMES.has(value)) {
    return dslDiagnostics.fail({
      code: "PH-DEF-NAME-INVALID",
      path,
      message: `${value} is a built-in error name, so a thrown ${value} could not be told apart from this error.`,
      expected: "a name that is not Error, Object, or a built-in error",
      received: value,
      repair:
        "Give the error a name that says what went wrong, such as ItemNotFound.",
    });
  }
  return value;
}

function errorCode(name: string, value: unknown): string {
  if (value === undefined) return deriveErrorCode(name);
  if (typeof value === "string" && isScreamingSnakeCase(value)) {
    return value;
  }
  return dslDiagnostics.fail({
    code: "PH-DEF-ERROR-CODE-INVALID",
    path: ["options", "code"],
    message: `The code of error ${name} is not SCREAMING_SNAKE_CASE.`,
    expected:
      "uppercase letters, digits, and single underscores, starting with a letter",
    received: typeof value === "string" ? value : describeReceived(value),
    repair: `Use a code such as ${JSON.stringify(deriveErrorCode(name))}, or omit code to derive that one from the name.`,
  });
}

function isBlank(message: string | undefined): boolean {
  return (
    message === undefined ||
    (typeof message === "string" && message.trim() === "")
  );
}

// A thrown instance's name as the base reducer records it: a class that never
// set its own name reports "Error", and its constructor has the name.
function thrownName(value: object, name: unknown): string | undefined {
  const { constructor } = value as {
    readonly constructor?: { name?: unknown };
  };
  return [name, constructor?.name].find(
    (candidate): candidate is string =>
      typeof candidate === "string" &&
      candidate !== "" &&
      candidate !== "Error" &&
      candidate !== "Object",
  );
}

const instanceExtensions = new WeakMap<object, Record<string, unknown>>();

function reportedIdentity(
  value: unknown,
): { readonly code: unknown; readonly name: unknown } | undefined {
  if (value === null || typeof value !== "object") return undefined;
  const carrier = value as {
    readonly errorCode?: unknown;
    readonly errorName?: unknown;
    readonly kind?: unknown;
    readonly code?: unknown;
    readonly name?: unknown;
    readonly extensions?: unknown;
  };
  if (carrier.errorCode != null) {
    return {
      code: carrier.errorCode,
      name: carrier.errorName ?? thrownName(value, carrier.name),
    };
  }
  if (carrier.kind === "reducer-error") {
    return { code: carrier.code, name: carrier.name };
  }
  const extensions = carrier.extensions as
    | { readonly code?: unknown; readonly errorName?: unknown }
    | null
    | undefined;
  if (extensions !== null && typeof extensions === "object") {
    // A host error can share a code, so a GraphQL error must name the error.
    return typeof extensions.errorName === "string"
      ? { code: extensions.code, name: extensions.errorName }
      : undefined;
  }
  return undefined;
}

function createErrorClass(name: string, code: string): OperationErrorClass {
  const errorClass = {
    [name]: class extends Error {
      readonly errorCode = code;

      constructor(message?: string, options?: ErrorOptions) {
        super(isBlank(message) ? name : message, options);
      }
    },
  }[name];
  Object.defineProperties(errorClass.prototype, {
    name: { value: name, writable: true, configurable: true },
    extensions: {
      configurable: true,
      get(this: object) {
        let extensions = instanceExtensions.get(this);
        if (extensions === undefined) {
          extensions = { code, errorName: name };
          instanceExtensions.set(this, extensions);
        }
        return extensions;
      },
      set(this: { extensions: Record<string, unknown> }, fields: unknown) {
        if (fields === null || typeof fields !== "object") return;
        Object.assign(this.extensions, fields, { code, errorName: name });
      },
    },
  });
  Object.defineProperties(errorClass, {
    errorCode: { value: code, enumerable: true },
    is: {
      value(value: unknown): boolean {
        const reported = reportedIdentity(value);
        return (
          reported !== undefined &&
          reported.code === code &&
          (reported.name == null || reported.name === name)
        );
      },
    },
    describe: {
      // The listing keeps `this`, so the compiler refuses one made from a
      // subclass or a detached call.
      value(this: unknown, description: unknown) {
        if (typeof description !== "string" || description.trim() === "") {
          return dslDiagnostics.fail({
            code: "PH-DEF-OPTION-INVALID",
            path: ["description"],
            message: `${name}.describe takes this operation's wording of the error.`,
            expected: "non-blank text",
            received:
              typeof description === "string"
                ? JSON.stringify(description)
                : describeReceived(description),
            repair: `Pass the wording, as in ${name}.describe("…"), or list ${name} itself to use its declared description.`,
          });
        }
        const listing = Object.freeze({ error: this, description });
        registerErrorListing(listing);
        return listing;
      },
    },
  });
  return Object.freeze(errorClass) as unknown as OperationErrorClass;
}

/**
 * Declares an operation error. Its code is `options.code`, or the name in
 * SCREAMING_SNAKE_CASE. The code's type is exact when `options` is an object
 * literal: options typed without `code` are typed with the derived code even
 * if they carry one at runtime. An upgrade reducer throws a plain `Error`,
 * because an error named like a reactor error (`DocumentNotFoundError`) is
 * classified as that job error.
 */
function operationError<const N extends string>(
  name: N,
  options?: ErrorDetails & { readonly code?: undefined },
): OperationErrorClass<N, ConstantCase<N>>;
function operationError<const N extends string, const C extends string>(
  name: N,
  options: ErrorDetails & { readonly code: ErrorCode<C> },
): OperationErrorClass<N, C>;
function operationError<
  const N extends string,
  const C extends string | undefined,
>(
  name: N,
  options?: ErrorDetails & { readonly code?: WidenedCode<C> },
): OperationErrorClass<N, string>;
function operationError(
  name: string,
  options: unknown = {},
): OperationErrorClass {
  const validName = errorName(name);
  const config = snapshotDescriptorOptions(options, ERROR_OPTION_KEYS, [
    "options",
  ]);
  const code = errorCode(validName, config.code);
  const errorClass = createErrorClass(validName, code);
  registerOperationError(errorClass, {
    name: validName,
    code,
    description: stringOption(config, "description", ["options"]),
    template: stringOption(config, "template", ["options"]),
  });
  return errorClass;
}

export { operationError };
