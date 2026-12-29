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

export function registerCourier(
  _webhooks: IWebhookScope,
  _dispatch: IProcessorDispatch,
  _verify: WebhookVerification,
): Promise<Pick<IWebhookEndpoints, "endpointFor"> | undefined> {
  return Promise.resolve(undefined);
}
