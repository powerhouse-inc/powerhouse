/** The `fetch` a client's HTTP requests go through. */
export type GraphQLFetch = typeof globalThis.fetch;

/** The global `fetch`, read per call so a later replacement is honoured. */
export const globalFetch: GraphQLFetch = (input, init) =>
  globalThis.fetch(input, init);

/**
 * Whether `fetch` here is Node's (undici), which resends a request answered
 * 421 and can fail the resend of a buffered body. A page, Electron's renderer
 * included, has a `document`.
 */
export function isNodeFetch(): boolean {
  const scope = globalThis as {
    process?: { versions?: { node?: unknown } };
    document?: unknown;
  };
  return (
    typeof scope.process?.versions?.node === "string" &&
    scope.document === undefined
  );
}

/**
 * Sends a string body as a stream, which fetch never resends, so a 421 comes
 * back as itself. Browsers keep buffered bodies: Chrome streams an upload only
 * over HTTP/2.
 */
export function withStreamedBodies(
  inner: GraphQLFetch = globalFetch,
): GraphQLFetch {
  return (input, init) => {
    const body = init?.body;
    if (typeof body !== "string") {
      return inner(input, init);
    }
    // Not `new Blob([body]).stream()`: under Node 24 a Blob's stream keeps the
    // caller's async context alive for good.
    const bytes = new TextEncoder().encode(body);
    const streamed = {
      ...init,
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes);
          controller.close();
        },
      }),
      duplex: "half",
    } as RequestInit;
    // Node 24's fetch can try to replay a stream for HTTP authentication,
    // turning a 401 into a network error. Bearers use an explicit header.
    if (isNodeFetch() && !(input instanceof Request))
      streamed.credentials ??= "omit";
    return inner(input, streamed);
  };
}

const streamedGlobalFetch = withStreamedBodies(globalFetch);

/** A Switchboard backend's default transport: streamed bodies under Node only. */
export const switchboardFetch: GraphQLFetch = (input, init) =>
  isNodeFetch() ? streamedGlobalFetch(input, init) : globalFetch(input, init);

/** Bounds each request, headers through body; rejects with a `TimeoutError`. */
export function withRequestDeadline(
  timeoutMs: number,
  inner: GraphQLFetch = globalFetch,
): GraphQLFetch {
  return (input, init) => {
    const deadline = AbortSignal.timeout(timeoutMs);
    const signal = init?.signal
      ? AbortSignal.any([init.signal, deadline])
      : deadline;
    return inner(input, { ...init, signal });
  };
}

/**
 * Whether a request failed at a deadline rather than by its caller's abort:
 * this transport's own (`TimeoutError`, a DOMException) or the router's probe
 * deadline (`ProbeTimeoutError`, reactor-router's dispatcher.ts).
 */
export function isDeadlineError(error: unknown): boolean {
  const name = (error as { name?: unknown } | null)?.name;
  return name === "TimeoutError" || name === "ProbeTimeoutError";
}
