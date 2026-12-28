import type { ProcessorFactoryBuilder } from "@powerhousedao/reactor-browser";
import { registerCourier } from "./courier/register.js";

const setupDepot: ProcessorFactoryBuilder = async ({ http, dispatch }) => {
  const secret = process.env.COURIER_SECRET;
  if (http && secret) {
    const endpoints = await registerCourier(http.webhooks, dispatch, {
      scheme: "hmac-prefixed",
      secret,
    });
    http.post("courier/:orderId", async (request, { params }) => {
      if (request.headers.get("x-depot-token") !== process.env.DEPOT_TOKEN) {
        return new Response(null, { status: 403 });
      }
      if (!endpoints) return new Response(null, { status: 503 });
      return Response.json(await endpoints.endpointFor(params.orderId!));
    });
  }
  return () => Promise.resolve([]);
};

export const processorFactoryBuilders: ProcessorFactoryBuilder[] = [setupDepot];
