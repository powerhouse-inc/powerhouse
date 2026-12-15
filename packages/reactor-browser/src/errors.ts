import type { SubmittedActionResult } from "@powerhousedao/reactor";
import type { RejectedOperationOutcome } from "@powerhousedao/shared/document-model";

export class UnsupportedDocumentTypeError extends Error {
  constructor(documentType: string) {
    super(`Document type ${documentType} is not supported`);
    this.name = "UnsupportedDocumentTypeError";
  }

  static override isError(
    error: unknown,
  ): error is UnsupportedDocumentTypeError {
    return (
      Error.isError(error) && error.name === "UnsupportedDocumentTypeError"
    );
  }
}

export class DocumentModelNotFoundError extends Error {
  readonly documentType: string;
  override readonly name = "DocumentModelNotFoundError";

  constructor(documentType: string) {
    super(`Document model module for type ${documentType} not found`);
    this.documentType = documentType;
  }

  static override isError(error: unknown): error is DocumentModelNotFoundError {
    return Error.isError(error) && error.name === "DocumentModelNotFoundError";
  }
}

export class DocumentTypeMismatchError extends Error {
  constructor(documentId: string, expectedType: string, actualType: string) {
    super(
      `Document ${documentId} is not of type ${expectedType}. Actual type: ${actualType}`,
    );
  }
}

export class NoSelectedDocumentError extends Error {
  constructor() {
    super(
      "There is no selected document. Did you mean to call 'useSelectedDocumentSafe' instead?",
    );
  }
}

/** A dispatched action the document did not apply: its operation is stored at `index`, state
 * unchanged, because the reducer threw (`reducer-error`) or the write was denied (`denied`).
 * `errorName` and `errorCode` are the declared error's, when the job result carries them
 * (base-reducer 2), so `ItemNotFound.is(error)` matches. */
export class OperationRejectedError extends Error {
  override readonly name = "OperationRejectedError";
  readonly actionId: string;
  readonly index: number;
  readonly kind: "reducer-error" | "denied";
  declare readonly errorName?: string;
  declare readonly errorCode?: string;

  private constructor(
    readonly documentId: string,
    readonly scope: string,
    readonly actionType: string,
    result: SubmittedActionResult & RejectedOperationOutcome,
  ) {
    super(result.kind === "denied" ? result.reason : result.message);
    this.actionId = result.actionId;
    this.index = result.index;
    this.kind = result.kind;
    if (result.kind === "reducer-error") {
      Object.assign(this, {
        ...(result.name !== undefined && { errorName: result.name }),
        ...(result.code !== undefined && { errorCode: result.code }),
      });
    }
  }

  /** The rejection a job result reports, or undefined when the action applied. */
  static fromResult(
    documentId: string,
    actionType: string,
    result: SubmittedActionResult,
  ): OperationRejectedError | undefined {
    return result.kind === "applied"
      ? undefined
      : new OperationRejectedError(
          documentId,
          result.scope,
          actionType,
          result,
        );
  }

  static override isError(error: unknown): error is OperationRejectedError {
    return Error.isError(error) && error.name === "OperationRejectedError";
  }
}
