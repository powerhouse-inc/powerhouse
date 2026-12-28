import type {
  IProcessorDispatch,
  IWebhookEndpoints,
  IWebhookScope,
  WebhookVerification,
} from "@powerhousedao/shared/processors";

export type Notice = {
  deliveryId: string;
  shipmentId: string;
  arrivedAt: string;
};

export async function registerCourier(
  webhooks: IWebhookScope,
  dispatch: IProcessorDispatch,
  verify: WebhookVerification,
): Promise<IWebhookEndpoints | undefined> {
  return undefined;
}
