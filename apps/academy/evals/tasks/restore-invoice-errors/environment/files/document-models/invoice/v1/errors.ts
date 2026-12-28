export class LineAlreadyExists extends Error {
  errorCode = "DUPLICATE_LINE";
}

export class LineNotFound extends Error {
  errorCode = "UNKNOWN_LINE";
}
