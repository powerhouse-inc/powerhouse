import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

export async function partnerRegistry(name: string) {
  const entry = await readFile(
    new URL("./scorecard.ts", import.meta.url),
    "utf8",
  );
  const manifest = JSON.stringify({ name, version: "1.0.0" });
  const cdn = `/-/cdn/${name}`;
  const registry = createServer((request, response) => {
    const path = decodeURIComponent(
      new URL(request.url!, "http://localhost").pathname,
    );
    if ([`${cdn}/package.json`, `${cdn}@1.0.0/package.json`].includes(path)) {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(manifest);
    } else if (path === `${cdn}@1.0.0/node/document-models/index.mjs`) {
      response.writeHead(200, { "content-type": "application/javascript" });
      response.end(entry);
    } else {
      response.writeHead(404);
      response.end();
    }
  });
  await new Promise<void>((resolve) =>
    registry.listen(0, "127.0.0.1", resolve),
  );
  const { port } = registry.address() as AddressInfo;
  return {
    registryUrl: `http://127.0.0.1:${port}/`,
    close: () =>
      new Promise<void>((resolve) => registry.close(() => resolve())),
  };
}
