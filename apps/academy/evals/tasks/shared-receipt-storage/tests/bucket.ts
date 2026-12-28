import { randomUUID } from "node:crypto";
import { createFixtureServer } from "./grader-kit/http.js";
import { freePort } from "./grader-kit/host-fixture-process.js";

export async function receiptBucket() {
  const port = await freePort();
  const config = {
    endpoint: `http://127.0.0.1:${port}`,
    bucket: "finance-" + randomUUID(),
    region: "us-east-2",
    prefix: "reports/" + randomUUID(),
    accessKeyId: "test-" + randomUUID(),
    secretAccessKey: randomUUID(),
  };
  const objects = new Map<string, Buffer>();
  const downloads: string[] = [];
  const server = createFixtureServer(async (request, response) => {
    const url = new URL(request.url!, config.endpoint);
    const path = url.pathname;
    if (request.method === "HEAD") {
      response.writeHead(objects.has(path) ? 200 : 404).end();
      return;
    }
    const credential = url.searchParams.get("X-Amz-Credential");
    if (
      !credential?.startsWith(config.accessKeyId + "/") ||
      !credential.includes("/" + config.region + "/") ||
      !url.searchParams.get("X-Amz-Signature")
    ) {
      response.writeHead(403).end();
      return;
    }
    if (request.method === "PUT") {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk);
      objects.set(path, Buffer.concat(chunks));
      response.writeHead(200).end();
      return;
    }
    const data = objects.get(path);
    if (request.method !== "GET" || !data) {
      response.writeHead(404).end();
      return;
    }
    downloads.push(path);
    response.setHeader("content-type", "application/pdf");
    response.end(data);
  });
  await new Promise<void>((resolve) =>
    server.listen(port, "127.0.0.1", resolve),
  );
  return { config, objects, downloads, stop: () => server.close() };
}
