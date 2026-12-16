/* eslint-disable @typescript-eslint/no-empty-object-type */
/* eslint-disable @typescript-eslint/no-unused-vars */
import * as z from "zod";
import type {
  AddEntryInput,
  Entry,
  LedgerState,
  RemoveEntryInput,
} from "./types.js";

type Properties<T> = Required<{
  [K in keyof T]: z.ZodType<T[K]>;
}>;

type definedNonNullAny = {};

export const isDefinedNonNullAny = (v: any): v is definedNonNullAny =>
  v !== undefined && v !== null;

export const definedNonNullAnySchema = z
  .any()
  .refine((v) => isDefinedNonNullAny(v));

export function AddEntryInputSchema(): z.ZodObject<Properties<AddEntryInput>> {
  return z.object({
    amount: z.number(),
    id: z.string(),
    memo: z.string().nullish(),
  });
}

export function EntrySchema(): z.ZodObject<Properties<Entry>> {
  return z.object({
    __typename: z.literal("Entry").optional(),
    amount: z.number(),
    id: z.string(),
    memo: z.string().nullish(),
  });
}

export function LedgerStateSchema(): z.ZodObject<Properties<LedgerState>> {
  return z.object({
    __typename: z.literal("LedgerState").optional(),
    balance: z.number(),
    entries: z.array(z.lazy(() => EntrySchema())),
  });
}

export function RemoveEntryInputSchema(): z.ZodObject<
  Properties<RemoveEntryInput>
> {
  return z.object({
    id: z.string(),
  });
}
