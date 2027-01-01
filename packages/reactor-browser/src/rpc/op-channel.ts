import type {
  MessageRouter,
  ClientMessage,
  OpKind,
} from "@powerhousedao/reactor/rpc";

export const RPC_DEFAULT_TIMEOUT_MS = 30_000;

export function toVoid(promise: Promise<unknown>): Promise<void> {
  return promise.then(() => undefined);
}

export interface IOpChannel {
  call(method: string, args?: unknown[]): Promise<unknown>;
  callVoid(method: string, args?: unknown[]): Promise<void>;
}

export function opChannel(
  router: MessageRouter,
  kind: OpKind,
  timeoutMs: number = RPC_DEFAULT_TIMEOUT_MS,
): IOpChannel {
  const call = (method: string, args: unknown[] = []): Promise<unknown> => {
    if (kind === "db-op" && !router.connected)
      return Promise.reject(new Error("Relational worker disconnected."));
    return router.request(
      (id) => ({ k: kind, id, method, args }) as ClientMessage,
      {
        timeoutMs,
        // The worker may be busy running synchronous SQL. A missed heartbeat
        // alone cannot tell us the outcome of a write already submitted.
        setup:
          kind === "db-op"
            ? (id) =>
                router.rejectOnDisconnect(
                  id,
                  {
                    name: "Error",
                    message:
                      "Relational worker disconnected. Check the result before retrying a write.",
                  },
                  "closed",
                )
            : undefined,
      },
    );
  };
  return {
    call,
    callVoid: (method, args) => toVoid(call(method, args)),
  };
}
