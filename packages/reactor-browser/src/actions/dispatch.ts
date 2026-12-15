import { getPHStore } from "../hooks/ph-store.js";
import type { WriteReceipt } from "@powerhousedao/reactor";
import type {
  Action,
  DispatchOutcome,
  PHDocument,
} from "@powerhousedao/shared/document-model";
import { logger } from "document-model";
import { OperationRejectedError } from "../errors.js";
import { writeActions } from "./queue.js";
import { makeSignedActionsWithContext } from "./sign.js";

async function getDocument(
  documentId: string,
): Promise<PHDocument | undefined> {
  try {
    return await getPHStore()?.reactorClient?.get(documentId);
  } catch (error) {
    logger.debug(`Failed to get document with id ${documentId}:`, error);
    return undefined;
  }
}

/** An `OperationRejectedError` per action the job result reports as not applied. */
function rejectionsOf(
  receipt: WriteReceipt,
  actions: readonly Action[],
): OperationRejectedError[] {
  const typeOf = new Map(actions.map((action) => [action.id, action.type]));
  return (receipt.job.result?.actions ?? []).flatMap((result) => {
    const error = OperationRejectedError.fromResult(
      receipt.documentId,
      typeOf.get(result.actionId) ?? "",
      result,
    );
    return error ? [error] : [];
  });
}

/** Called once the write lands; `outcome.rejected` is empty when every action applied. */
export type DispatchSuccessCallback = (
  result: PHDocument,
  outcome: DispatchOutcome,
) => void;

/**
 * Dispatches actions to a document.
 * @param actionOrActions - The action or actions to dispatch.
 * @param document - The document to dispatch actions to.
 * @param onErrors - Callback invoked with an `OperationRejectedError` for each action the
 * document did not apply, or with why nothing was dispatched. Runs before `onSuccess`.
 * @param onSuccess - Callback invoked with the updated document once the write lands, after
 * `onErrors` and also when an action was rejected; `outcome.rejected` lists the rejections.
 * @returns The updated document, or undefined if the dispatch failed.
 */
export async function dispatchActions<TDocument = PHDocument, TAction = Action>(
  actionOrActions: TAction[] | TAction | undefined,
  document: TDocument | undefined,
  onErrors?: (errors: Error[]) => void,
  onSuccess?: DispatchSuccessCallback,
): Promise<PHDocument | undefined>;
/**
 * Dispatches actions to a document.
 * @param actionOrActions - The action or actions to dispatch.
 * @param documentId - The ID of the document to dispatch actions to.
 * @param onErrors - Callback invoked with an `OperationRejectedError` for each action the
 * document did not apply. Runs before `onSuccess`.
 * @param onSuccess - Callback invoked with the updated document once the write lands, after
 * `onErrors` and also when an action was rejected; `outcome.rejected` lists the rejections.
 * @returns The updated document, or undefined if the dispatch failed.
 */
export async function dispatchActions(
  actionOrActions: Action[] | Action | undefined,
  documentId: string,
  onErrors?: (errors: Error[]) => void,
  onSuccess?: DispatchSuccessCallback,
): Promise<PHDocument | undefined>;
export async function dispatchActions(
  actionOrActions: Action[] | Action | undefined,
  documentOrDocumentId: PHDocument | string | undefined,
  onErrors?: (errors: Error[]) => void,
  onSuccess?: DispatchSuccessCallback,
): Promise<PHDocument | undefined> {
  const document =
    typeof documentOrDocumentId === "string"
      ? await getDocument(documentOrDocumentId)
      : documentOrDocumentId;

  if (!document) {
    const message = `Document with id ${JSON.stringify(documentOrDocumentId)} not found`;
    logger.error(message);
    onErrors?.([new Error(message)]);
    return;
  }

  const signedActionsWithContext = makeSignedActionsWithContext(
    actionOrActions,
    document,
  );
  if (!signedActionsWithContext) {
    const message = "No signed actions with context found";
    logger.error(message);
    onErrors?.([new Error(message)]);
    return;
  }
  const { receipt, document: result } = await writeActions(
    document,
    signedActionsWithContext,
  );

  const rejected = rejectionsOf(receipt, signedActionsWithContext);
  if (onErrors && rejected.length) {
    onErrors(rejected);
  }
  onSuccess?.(result, { rejected });

  return result;
}
