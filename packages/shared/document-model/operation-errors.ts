import { pascalCase } from "change-case";
import type {
  DocumentSpecification,
  OperationErrorSpecification,
} from "./types.js";

/** The name and code a reducer error reports for a stored error. */
export type OperationErrorIdentity = {
  /** The stored name in PascalCase: the error's class name. */
  readonly name: string;
  /** The stored code without surrounding whitespace, or `name` when empty. */
  readonly code: string;
};

/**
 * One operation's listing of an error in a stored specification, as a reducer
 * error reports it.
 */
export type OperationErrorListing = OperationErrorIdentity & {
  /** The module that holds the operation. */
  readonly module: string;
  /** The operation's stored name, such as `ADD_ITEM`. */
  readonly operation: string;
  /** This operation's wording; empty text reads as none. */
  readonly description: string | null;
  readonly template: string | null;
};

/**
 * The identity a reducer reports for a stored error, or `undefined` when the
 * error has no name, so codegen generates no class for it.
 */
export function operationErrorIdentity(
  error: Partial<Pick<OperationErrorSpecification, "name" | "code">>,
): OperationErrorIdentity | undefined {
  const name = typeof error.name === "string" ? pascalCase(error.name) : "";
  if (name === "") return undefined;
  const code = typeof error.code === "string" ? error.code.trim() : "";
  return { name, code: code || name };
}

function text(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

/**
 * Every error listing of a specification, or of one operation, in spec order.
 * It reads legacy and code-first specifications alike. An error listed by
 * several operations appears once per operation; group by `name` and `code`
 * for a catalog. Errors without a name are left out, as codegen leaves them
 * out.
 */
export function listOperationErrors(
  specification: Pick<DocumentSpecification, "modules">,
  operation?: string,
): OperationErrorListing[] {
  return specification.modules.flatMap((module) =>
    module.operations.flatMap((spec) => {
      if (!spec.name || (operation !== undefined && spec.name !== operation)) {
        return [];
      }
      // A reactor serves a stored specification without validating it, so a
      // malformed error list reads as no errors rather than failing.
      const errors: unknown[] = Array.isArray(spec.errors) ? spec.errors : [];
      return errors.flatMap((value) => {
        if (typeof value !== "object" || value === null) return [];
        const error = value as Partial<OperationErrorSpecification>;
        const identity = operationErrorIdentity(error);
        if (identity === undefined) return [];
        return [
          {
            module: module.name,
            operation: spec.name as string,
            ...identity,
            description: text(error.description),
            template: text(error.template),
          },
        ];
      });
    }),
  );
}
