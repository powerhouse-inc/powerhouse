import type {
  IProcessorDispatch,
  IWebhookScope,
  WebhookVerification,
} from "@powerhousedao/shared/processors";
import { WorkOrder } from "../../document-models/work-order/index.js";

export type Notice = {
  deliveryId: string;
  shipmentId: string;
  arrivedAt: string;
};

export function registerCourier(
  webhooks: IWebhookScope,
  dispatch: IProcessorDispatch,
  verify: WebhookVerification,
) {
  return webhooks.register({
    name: "courier",
    defaults: {
      methods: ["POST"],
      verify,
      dedupe: { field: "deliveryId", ttlSeconds: 300 },
    },
    async onRequest(request) {
      const { shipmentId, arrivedAt } = request.body as Notice;
      await dispatch.execute(request.key, "main", [
        WorkOrder.actions.recordArrival({ shipmentId, arrivedAt }),
      ]);
      return { status: 202 };
    },
  });
}
