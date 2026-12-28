import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

export async function accountingService(
  company: string,
  invoices: Record<string, number>,
  initialKey: string,
) {
  let current = initialKey;
  const requests: { path: string; key: string }[] = [];
  const server = createServer((req, res) => {
    const key = req.headers.authorization?.replace(/^Bearer /, "") ?? "";
    const path = req.url ?? "/";
    requests.push({ path, key });
    res.setHeader("content-type", "application/json");
    if (key !== current) {
      res.writeHead(401).end("{}");
      return;
    }
    if (path === "/company") {
      res.end(JSON.stringify({ company }));
      return;
    }
    const invoiceId = decodeURIComponent(path.slice("/invoices/".length));
    if (!path.startsWith("/invoices/") || !Object.hasOwn(invoices, invoiceId)) {
      res.writeHead(404).end("{}");
      return;
    }
    res.end(JSON.stringify({ invoiceId, amountCents: invoices[invoiceId] }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    requests,
    rotate(key: string) {
      current = key;
    },
    close() {
      server.close();
    },
  };
}
