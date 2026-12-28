import { ZodError } from "zod";
import {
  ab2hex,
  buildOperationSignatureMessage,
  buildOperationSignatureParams,
} from "./crypto.js";
import {
  InvalidActionInputError,
  InvalidActionInputZodError,
} from "./errors.js";
import type { Operation, OperationContext } from "./operations.js";
import {
  RedoActionInputSchema,
  SetNameActionInputSchema,
  SetPreferredEditorActionInputSchema,
  SetSlugActionInputSchema,
  RetractActionInputSchema,
  UndoActionInputSchema,
} from "./schemas.js";
import type {
  ActionSigner,
  AppActionSigner,
  Signature,
  UserActionSigner,
} from "./signatures.js";
import type {
  ActionSignatureContext,
  ActionSigningHandler,
  NOOPAction,
  RetractAction,
  RedoAction,
  SetNameAction,
  SetPreferredEditorAction,
  SetSlugAction,
  UndoAction,
} from "./types.js";
import { nextAuthTimestamp } from "./action-id.js";
import { deriveOperationId, generateActionId } from "./utils.js";

export { nextAuthTimestamp };

/**
 * Cancels the last `count` operations.
 *
 * @param count - Number of operations to cancel
 * @category Actions
 */
export const undo = (count = 1, scope = "global") =>
  createAction<UndoAction>(
    "UNDO",
    { count },
    undefined,
    UndoActionInputSchema,
    scope,
  );

/**
 * Cancels the last `count` {@link undo | UNDO} operations.
 *
 * @param count - Number of UNDO operations to cancel
 * @category Actions
 */
export const redo = (count = 1, scope = "global") =>
  createAction<RedoAction>(
    "REDO",
    { count },
    undefined,
    RedoActionInputSchema,
    scope,
  );

export const noop = (scope = "global") =>
  createAction<NOOPAction>("NOOP", {}, undefined, undefined, scope);

/**
 * Retracts the action with id `target` on base-reducer 3.
 *
 * @category Actions
 */
export const retract = (target: string, scope = "global") =>
  createAction<RetractAction>(
    "RETRACT",
    { target },
    undefined,
    RetractActionInputSchema,
    scope,
  );

// TODO improve base actions type

/**
 * Helper function to be used by action creators.
 *
 * @remarks
 * Creates an action with the given type and input properties. The input
 * properties default to an empty object.
 *
 * @typeParam A - Type of the action to be returned.
 *
 * @param type - The type of the action.
 * @param input - The input properties of the action.
 * @param _attachments - Deprecated and ignored. Retained so action creators
 *   generated before the attachment-system removal keep their 5-argument shape.
 * @param validator - The validator to use for the input properties.
 * @param scope - The scope of the action, can either be 'global' or 'local'.
 *
 * @throws Error if the type is empty or not a string.
 *
 * @returns The new action.
 */
export function createAction<TAction extends Action>(
  type: TAction["type"],
  input?: TAction["input"],
  // Deprecated, ignored. Retained so action creators generated before the
  // legacy attachment system was removed keep their 5-argument call shape.
  _attachments?: unknown,
  validator?: () => { parse(v: unknown): TAction["input"] },
  scope: Action["scope"] = "global",
): TAction {
  if (!type) throw new Error("Empty action type");
  if (typeof type !== "string")
    throw new Error(`Invalid action type: ${JSON.stringify(type)}`);

  const action: Action = {
    id: generateActionId(),
    timestampUtcMs:
      scope === "auth" ? nextAuthTimestamp() : new Date().toISOString(),
    type,
    input,
    scope,
  };

  try {
    validator?.().parse(action.input);
  } catch (error) {
    if (error instanceof ZodError) {
      throw new InvalidActionInputZodError(error.issues);
    }
    throw new InvalidActionInputError(error);
  }

  return action as TAction;
}

/**
 * This function should be used instead of { ...action } to ensure
 * that extra properties are not included in the action.
 */
export const actionFromAction = (action: Action): Action => {
  return {
    id: action.id,
    timestampUtcMs: action.timestampUtcMs,
    type: action.type,
    input: action.input,
    scope: action.scope,
    context: action.context,
  };
};

export const operationFromAction = (
  action: Action,
  index: number,
  skip: number,
  context: OperationContext,
): Operation => {
  return {
    ...action,
    action,
    id: deriveOperationId(
      context.documentId,
      context.scope,
      context.branch,
      action.id,
    ),
    timestampUtcMs: action.timestampUtcMs,
    hash: "",
    error: undefined,

    index,
    skip,
  };
};

export const operationFromOperation = (
  operation: Operation,
  index: number,
  skip: number,
  context: OperationContext,
): Operation => {
  const id = deriveOperationId(
    context.documentId,
    context.scope,
    context.branch,
    operation.action.id,
  );

  return {
    ...operation,
    hash: "",
    error: undefined,
    index,
    skip,
    id,
  };
};

export const operationWithContext = (
  operation: Operation,
  context: ActionContext,
): Operation => {
  if (!operation.action) {
    throw new Error("Operation has no action");
  }

  return {
    ...operation,
    action: {
      ...operation.action,
      context,
    },
  };
};

export const actionContext = (): ActionContext => ({});

export const actionSigner = (
  user: UserActionSigner,
  app: AppActionSigner,
  signatures: Signature[] = [],
): ActionSigner => ({
  user,
  app,
  signatures,
});

export async function buildOperationSignature(
  context: ActionSignatureContext,
  signMethod: ActionSigningHandler,
): Promise<Signature> {
  const params = buildOperationSignatureParams(context);
  const message = buildOperationSignatureMessage(params);
  const signature = await signMethod(message);
  return [...params, `0x${ab2hex(signature)}`];
}

/**
 * Changes the name of the document.
 *
 * @param name - The name to be set in the document.
 * @category Actions
 */
export const setName = (name: string | { name: string }) =>
  createAction<SetNameAction>(
    "SET_NAME",
    typeof name === "string" ? { name } : name,
    undefined,
    SetNameActionInputSchema,
    // TODO: THIS IS A BUG: This needs to be changed to a HEADER scope action if it's changing the header.
    "global",
  );

/**
 * Changes the preferred editor recorded in the document header meta.
 *
 * Passing `null` clears the preferred editor.
 *
 * @category Actions
 */
export const setPreferredEditor = (
  input: string | null | { preferredEditor: string | null },
) =>
  createAction<SetPreferredEditorAction>(
    "SET_PREFERRED_EDITOR",
    typeof input === "object" && input !== null
      ? input
      : { preferredEditor: input },
    undefined,
    SetPreferredEditorActionInputSchema,
    "header",
  );
/**
 * Gives the document a slug, its name on the reactor that serves it. The last
 * document to claim a slug holds it.
 *
 * @category Actions
 */
export const setSlug = (slug: string) =>
  createAction<SetSlugAction>(
    "SET_SLUG",
    { slug },
    undefined,
    SetSlugActionInputSchema,
    "header",
  );

export const baseActions = {
  setName,
  setPreferredEditor,
  setSlug,
  undo,
  redo,
  noop,
};

export { baseActions as actions };

/**
 * The context of an action.
 */
export type ActionContext = {
  /** The index of the previous operation, showing intended ordering. */
  prevOpIndex?: number;

  /** The hash of the previous operation, showing intended state. */
  prevOpHash?: string;

  /** A nonce, to cover specific signing attacks and to prevent replay attacks from no-ops. */
  nonce?: string;

  /** The signer of the action. */
  signer?: ActionSigner;
};

/**
 * Defines the basic structure of an action.
 */
export type Action = {
  /** The id of the action. This is distinct from the operation id. */
  id: string;

  /** The name of the action. */
  type: string;

  /** The timestamp of the action. */
  timestampUtcMs: string;

  /** The payload of the action. */
  input: unknown;

  /** The scope of the action */
  scope: string;

  /** The context of the action. */
  context?: ActionContext;
};
