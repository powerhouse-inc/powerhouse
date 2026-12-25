---
title: State schema reference
description: Every `ph` builder and scalar for document model state and inputs, their options, the GraphQL and TypeScript types they produce, and the rules checked when a model loads. Read it when you choose a field's type or fix an error that `ph model check` reports.
---

# State schema reference

The `ph` object from `document-model` declares the types of a document model's state and operation inputs. Each builder produces a GraphQL type for the model's schema and a TypeScript type for code.

## Named types

| Builder | GraphQL | Notes |
| --- | --- | --- |
| `ph.object(name, { fields, description?, implements? })` | `type` | State types. `implements` lists `ph.interface` types. |
| `ph.interface(name, { fields, description?, implements? })` | `interface` | |
| `ph.union(name, { members, description? })` | `union` | One or more `ph.object` members, each listed once. |
| `ph.enum(name, { values, description? })` | `enum` | One or more values. A value is a string or `{ name, description?, deprecated? }`. `true`, `false` and `null` are refused. |
| `ph.input(name, { fields, description? })` | `input` | A named input type. |
| `ph.input({ fields, description? })` | `input <Operation>Input` | An operation's inline input, named after the operation. The fields alone are a [shortcut](04-add-operations.md#shorten-an-input) for it. |

## Field uses

| Builder | GraphQL | TypeScript |
| --- | --- | --- |
| `ph.<Scalar>(options?)` | the scalar | the scalar's value type |
| `ph.list(item, options?)` | `[Item]` | an array of the item's type |
| `ph.ref(Type, options?)` | `Type` | the type's value |
| `ph.ref(() => Type, options?)` | `Type` | the same, for a type declared later in the file |
| `MyScalar(options?)` | a scalar of your own, made with `defineScalar` | the scalar's value type |

`required: true` adds `!` in GraphQL. In TypeScript, a required field has its type. An optional field is `T | null` in a state object, where every field is present. It is `T | null | undefined` in an input object, where a caller may omit it.

## Field options

| Option | Applies to | Effect |
| --- | --- | --- |
| `required` | every field use | `true` makes the field non-null. Default `false`. |
| `description` | every field use | The GraphQL description. |
| `deprecated` | every field use | The reason of a GraphQL `@deprecated`. |
| `defaultValue` | input fields | The GraphQL default. A caller may then omit the field, and the reducer receives `undefined` for it. |
| `equals` | string scalar fields | A regular expression the whole string must match, written as `@equals` in GraphQL. |

A list item takes `required` only. Put the other options on the `ph.list(...)` call.

## Scalars

| Builder | GraphQL | Value type | Accepts |
| --- | --- | --- | --- |
| `ph.String()` | `String` | `string` | a string |
| `ph.Boolean()` | `Boolean` | `boolean` | `true` or `false` |
| `ph.Int()` | `Int` | `number` | a number |
| `ph.Float()` | `Float` | `number` | a number |
| `ph.ID()` | `ID` | `string` | a string |
| `ph.OID()` | `OID` | `string` | a string: the id of an object inside the document |
| `ph.PHID()` | `PHID` | `string` | a string: the id of another document |
| `ph.OLabel()` | `OLabel` | `string` | a string |
| `ph.Currency()` | `Currency` | `string` | a string |
| `ph.Date()` | `Date` | `string` | an ISO 8601 date-time |
| `ph.DateTime()` | `DateTime` | `string` | an ISO 8601 date-time |
| `ph.EmailAddress()` | `EmailAddress` | `string` | an email address |
| `ph.URL()` | `URL` | `string` | a URL |
| `ph.EthereumAddress()` | `EthereumAddress` | `string` | `0x` and 40 hex digits |
| `ph.Address()` | `Address` | `` `${string}:0x${string}` `` | letters or digits, `:0x` and 40 hex digits, such as `eip155:0x0000000000000000000000000000000000000000` |
| `ph.AttachmentRef()` | `AttachmentRef` | `` `attachment://v${number}:${string}` `` | `attachment://v<n>:<hash>`. See [Add an attachment field](../09-attachments/02-add-an-attachment-field.md). |
| `ph.Money()` | `Amount_Money` | `number` | a number |
| `ph.Percentage()` | `Amount_Percentage` | `number` | a number |
| `ph.Tokens()` | `Amount_Tokens` | `number` | a number |
| `ph.Amount()` | `Amount` | `{ unit?: string; value: number }` | that object |
| `ph.AmountFiat()` | `Amount_Fiat` | `{ unit: string; value: number }` | that object |
| `ph.AmountCurrency()` | `Amount_Currency` | `{ unit: string; value: string }` | that object |
| `ph.AmountCrypto()` | `Amount_Crypto` | `{ unit: string; value: string }` | that object |
| `ph.Unknown()` | `Unknown` | `unknown` | any value |
| `ph.Upload()` | `Upload` | `any` | any value |

`ph.<Name>` with any other name fails with `PH-SCALAR-UNKNOWN`, except `ph.JSONObject`, which fails with `PH-SCALAR-INTERNAL`. `hostScalars` from `document-model`, such as `hostScalars.JSONObject()`, is for subgraphs only. A document model that uses one fails with `PH-SCALAR-INTERNAL`.

Declare a scalar of your own with `defineScalar` from `document-model/scalars`, and call it like the others: `HexColor({ required: true })`. Export it from `scalars/index.ts` under its own name, so hosts can register it.

## Rules checked when a model loads

These rules run when the declaration's file is imported, so `ph model check` reports them and `tsc` does not.

| Rule | Code |
| --- | --- |
| A type name matches `/^[_A-Za-z][_0-9A-Za-z]*$/` and does not start with `__`. | `PH-DEF-NAME-INVALID` |
| A type name is not a scalar's name, such as `Address`, `Date` or `Currency`. | `PH-DEF-NAME-INVALID` |
| Two different descriptors cannot share a type name. | `PH-DM-DUPLICATE-NAME` |
| The global root is `ph.object("<Name>State", ...)`, the local root `ph.object("<Name>LocalState", ...)`, where `<Name>` is the model's name in PascalCase. | `PH-DM-STATE-ROOT-INVALID` |
| `initialValue` is plain JSON data that the root's schema accepts. | `PH-DM-INITIAL-VALUE-INVALID` |
| A model declares `global`. | `PH-DM-DECLARATION-INVALID` |
| A model declares no scope other than `global` and `local`. | `PH-DM-SCOPE-UNSUPPORTED` |
| State references objects, interfaces, enums, and unions. Inputs reference inputs and enums. | `PH-DM-TYPE-POSITION-INVALID` |
| A state field has no `defaultValue`. | `PH-DM-DEFAULT-UNSUPPORTED` |
| An input does not contain itself through required fields. | `PH-DM-INPUT-CYCLE` |
| A named operation input is named `<Operation>Input`. | `PH-DM-DECLARATION-INVALID` |
| A scalar builder is called: `ph.String()`, not `ph.String`. | `PH-SCALAR-FACTORY-AS-FIELD` |
| A named type used as a field is wrapped: `ph.ref(LineItem)`. | `PH-DEF-TYPE-AS-FIELD` |

The rules for operation keys and for errors are in [Add operations](04-add-operations.md) and [Operation errors](05-operation-errors.md).

`auxiliaryTypes` in `scopes` lists named types to add to the model's schema that no state field references.
