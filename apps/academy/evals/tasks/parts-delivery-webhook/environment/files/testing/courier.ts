import { createHmac } from "node:crypto";
import type { Notice } from "../processors/courier/register.js";

export function deliver(url: string, notice: Notice, secret: string) {
  const body = JSON.stringify(notice, null, 2);
  const signature = createHmac("sha256", secret).update(body).digest("hex");
  return fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-hub-signature-256": `sha256=${signature}`,
    },
    body,
  });
}
