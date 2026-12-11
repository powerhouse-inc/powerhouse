export type ErrorCode = "EntryNotFoundError";

export interface ReducerError {
  errorCode: ErrorCode;
}

export class EntryNotFoundError extends Error implements ReducerError {
  errorCode = "EntryNotFoundError" as ErrorCode;
  constructor(message = "EntryNotFoundError") {
    super(message);
  }
}

export const errors = {
  RemoveEntry: { EntryNotFoundError },
};
