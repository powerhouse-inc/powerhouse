import { AsyncLocalStorage } from "node:async_hooks";
import type {
  Action,
  ActionSigningTarget,
  ISigner,
  Signature,
} from "@powerhousedao/shared/document-model";
import { bearerExpiresAt } from "@renown/sdk/bearer-audience";

/**
 * A forwarded command signs as its caller. The command runs in the instance
 * (see `command-control.ts`); the caller's key stays in the caller's process.
 * While the command runs, each action the instance's reactor client signs is
 * sent back over the open control connection (`sign-action`), and the caller
 * signs it, as an SSH agent signs for a forwarded session. The bearer of the
 * command's requests is the caller's too (`bearer`).
 *
 * The scope follows the command's asynchronous calls, as its output scope
 * does (`forwarded-output.ts`). Once the command ended, work it left running
 * cannot sign: it gets {@link CommandEndedError}, never the instance's own
 * signer. Outside any command, and in {@link asOwnSigner}, the instance signs
 * as itself (for a Cli, the signer its reactor configuration gives: its
 * agent's session).
 */

/** What an action's `context.signer` names, apart from its signatures. */
export interface SignerIdentity {
  user: { address: string; networkId: string; chainId: number };
  app: { name: string; key: string };
}

/** The asks a caller answers so that its command signs as the caller. */
export const SIGNING_ASKS = ["signer", "sign-action", "bearer"] as const;

/** What `hello` says when this instance's commands sign as their callers. */
export const COMMAND_SIGNING = 1;

/** Work a forwarded command left running tried to sign after the command ended. */
export class CommandEndedError extends Error {
  constructor() {
    super(
      "The command that started this work has ended: work it left running cannot sign as its caller.",
    );
    this.name = "CommandEndedError";
  }
}

/** How a running command reaches its caller. */
export interface CallerAsks {
  /** The identity the request carried, when the caller knew it already. */
  signer?: SignerIdentity;
  asks: ReadonlySet<string>;
  ask(kind: string, payload?: unknown): Promise<unknown>;
}

/** The caller's signer and bearer, for the command that runs for it. */
export interface CallerSigning {
  signer(): Promise<ISigner>;
  /**
   * Undefined when the caller does not lend its bearer. It names the host
   * `target` asks for (F3g); without one, the caller's store's.
   */
  bearer(target?: BearerFor): Promise<string | undefined>;
}

/** The host a lent bearer names: as `BearerTarget` of reactor-browser. */
export type BearerFor = { url: string; aud: string | false };

interface Scope {
  open: boolean;
  caller: CallerSigning;
}

const scopes = new AsyncLocalStorage<Scope | undefined>();

function isIdentity(value: unknown): value is SignerIdentity {
  const v = value as Partial<SignerIdentity> | undefined;
  return (
    typeof v?.user?.address === "string" &&
    typeof v.user.networkId === "string" &&
    typeof v.user.chainId === "number" &&
    typeof v.app?.name === "string" &&
    typeof v.app.key === "string" &&
    v.user.address !== "" &&
    v.app.key !== ""
  );
}

function isSignature(value: unknown, key: string): value is Signature {
  return (
    Array.isArray(value) &&
    value.length === 5 &&
    value.every((part) => typeof part === "string") &&
    value[1] === key
  );
}

/**
 * An `ISigner` whose actions the caller signs. Only actions are forwarded:
 * raw bytes would make the caller sign whatever it is handed.
 */
export function forwardedSigner(
  identity: SignerIdentity,
  ask: CallerAsks["ask"],
): ISigner {
  const signer = {
    user: { ...identity.user },
    app: { ...identity.app },
    sign: () =>
      Promise.reject(
        new Error("A forwarded command's caller signs actions only."),
      ),
    verify: () =>
      Promise.reject(
        new Error("A forwarded command's caller signs actions only."),
      ),
    async signAction(
      action: Action,
      target: ActionSigningTarget,
      abortSignal?: AbortSignal,
    ): Promise<Signature> {
      abortSignal?.throwIfAborted();
      const tuple = await ask("sign-action", {
        action: {
          id: action.id,
          type: action.type,
          scope: action.scope,
          input: action.input,
          timestampUtcMs: action.timestampUtcMs,
        },
        target: { documentId: target.documentId, branch: target.branch },
        previousStateHash: action.context?.prevOpHash ?? "",
      });
      if (!isSignature(tuple, identity.app.key)) {
        throw new Error(
          `The caller answered no signature of ${identity.app.key} for action ${action.id}.`,
        );
      }
      return tuple;
    },
  };
  // Not enumerable, so that copying the signer does not read it.
  Object.defineProperty(signer, "publicKey", {
    enumerable: false,
    get(): CryptoKey {
      throw new Error(
        "A forwarded command's signer has no key here: its caller holds it.",
      );
    },
  });
  return signer as unknown as ISigner;
}

/**
 * A bearer is asked for ten minutes and kept until shortly before it ends,
 * as its own `exp` says: a minute before, or a quarter of its life when that
 * is less. A bearer that names no host (the retry for a pre-F3g host) lives
 * a minute whatever was asked, so it is kept 45 seconds. One whose end
 * cannot be read is kept until a minute before the ten asked for.
 */
const BEARER_SECONDS = 600;
const BEARER_MARGIN_MS = 60_000;

/** Until when a bearer lent at `now` is lent again, without asking. */
export function bearerHeldUntil(token: string, now: number): number {
  const asked = now + BEARER_SECONDS * 1000 - BEARER_MARGIN_MS;
  const ends = bearerExpiresAt(token);
  if (ends === undefined) return asked;
  const margin = Math.min(BEARER_MARGIN_MS, Math.max(0, (ends - now) / 4));
  return Math.min(asked, ends - margin);
}

/** The signing of a command whose caller lists the {@link SIGNING_ASKS}. */
export function callerSigningOf(caller: CallerAsks): CallerSigning | undefined {
  if (!caller.asks.has("sign-action")) return undefined;
  let signer: Promise<ISigner> | undefined;
  // One per host a bearer names (F3g); "" is the caller's default.
  const bearers = new Map<string, { token: string; until: number }>();
  const identity = async (): Promise<SignerIdentity> => {
    if (caller.signer) return caller.signer;
    const answer = await caller.ask("signer");
    if (!isIdentity(answer)) {
      throw new Error("The caller named no identity to sign as.");
    }
    return answer;
  };
  return {
    signer: () =>
      (signer ??= identity()
        .then((known) =>
          forwardedSigner(known, (kind, payload) => caller.ask(kind, payload)),
        )
        .catch((error: unknown) => {
          signer = undefined;
          throw error;
        })),
    bearer: async (target) => {
      if (!caller.asks.has("bearer")) return undefined;
      const key = target ? String(target.aud) : "";
      const held = bearers.get(key);
      if (held && held.until > Date.now()) return held.token;
      const answer = (await caller.ask("bearer", {
        expiresIn: BEARER_SECONDS,
        ...(target ? { aud: target.aud } : {}),
      })) as { token?: unknown } | null;
      if (typeof answer?.token !== "string" || answer.token === "") {
        return undefined;
      }
      bearers.set(key, {
        token: answer.token,
        until: bearerHeldUntil(answer.token, Date.now()),
      });
      return answer.token;
    },
  };
}

/** Runs `work` signing as `caller` until it settles. */
export function withCallerSigning<T>(
  caller: CallerSigning | undefined,
  work: () => Promise<T>,
): Promise<T> {
  if (!caller) return scopes.run(undefined, work);
  const scope: Scope = { open: true, caller };
  let running: Promise<T>;
  try {
    running = scopes.run(scope, work);
  } catch (error) {
    scope.open = false;
    return Promise.reject(
      error instanceof Error ? error : new Error(String(error)),
    );
  }
  return running.finally(() => {
    scope.open = false;
  });
}

/** Runs `fn` signing as the instance, whatever command called (an agent's turn, a listener). */
export function asOwnSigner<T>(fn: () => T): T {
  return scopes.getStore() ? scopes.run(undefined, fn) : fn();
}

/**
 * The signer of a write made now: the caller's while its command runs,
 * {@link CommandEndedError} once it ended, else `own`.
 */
export function signerForWrite(
  own: (() => ISigner | undefined | Promise<ISigner | undefined>) | undefined,
): ISigner | undefined | Promise<ISigner | undefined> {
  const scope = scopes.getStore();
  if (scope?.open) return scope.caller.signer();
  if (scope) throw new CommandEndedError();
  return own?.();
}

/**
 * The bearer of a request made now to `target`: the caller's while its
 * command runs and the caller lends one, else `own`'s; it names the host
 * `target` asks for (F3g).
 */
export async function bearerForRequest(
  own: ((target?: BearerFor) => Promise<string | undefined>) | undefined,
  target?: BearerFor,
): Promise<string | undefined> {
  const scope = scopes.getStore();
  if (scope?.open) {
    const lent = await scope.caller.bearer(target);
    if (lent !== undefined) return lent;
  }
  return own?.(target);
}
