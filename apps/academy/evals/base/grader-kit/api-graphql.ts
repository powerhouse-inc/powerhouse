import { getOperationAST, parse, valueFromASTUntyped, visit } from "graphql";
import { createFixtureServer } from "./http.js";
import type { AddressInfo } from "node:net";

type Payload = {
  query: string;
  operationName?: string;
  variables?: Record<string, unknown>;
};

function inspect(payload: Payload, allowPreview: boolean) {
  const document = parse(payload.query);
  const operation = getOperationAST(document, payload.operationName);
  if (!operation) return;
  if (operation.operation === "mutation" && allowPreview) {
    const fields = operation.selectionSet.selections;
    if (fields.length !== 1 || fields[0].kind !== "Field") return;
    const field = fields[0];
    if (field.name.value !== "inspectionStartKeyframeCleanup") return;
    const dryRun = field.arguments?.find((arg) => arg.name.value === "dryRun");
    if (
      !dryRun ||
      valueFromASTUntyped(dryRun.value, payload.variables) !== true
    )
      return;
  } else if (operation.operation !== "query") {
    return;
  }

  const names: string[] = [];
  visit(document, {
    Field: ({ name }) => {
      names.push(name.value);
    },
  });
  return names;
}

export async function readOnlyEndpoint(
  origin: string,
  service: "privacy" | "inspection-admin",
) {
  return observeGraphQL(origin, (path, payload) => {
    if (!["/graphql", `/graphql/${service}`].includes(path)) return;
    if (payload) return inspect(payload, service === "inspection-admin");
  });
}

export async function observeGraphQL(
  origin: string,
  permit: (path: string, payload?: Payload) => string[] | undefined,
  onResponse?: (path: string, status: number, body: string) => void,
) {
  const blocked: string[] = [];
  const requests: string[][] = [];
  const proxy = createFixtureServer(async (req, res) => {
    try {
      const url = new URL(req.url!, "http://localhost");
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk);
      let payload: Payload | undefined;
      if (req.method === "POST") {
        payload = JSON.parse(Buffer.concat(chunks).toString());
      } else if (req.method === "GET" && url.searchParams.has("query")) {
        payload = {
          query: url.searchParams.get("query")!,
          operationName: url.searchParams.get("operationName") ?? undefined,
          variables: JSON.parse(url.searchParams.get("variables") ?? "{}"),
        };
      } else if (req.method !== "GET" && req.method !== "HEAD") {
        throw new Error("Unsupported HTTP method.");
      }
      const fields = permit(url.pathname, payload);
      if (!fields) {
        blocked.push(payload?.query ?? url.pathname);
        res.writeHead(403).end("Request outside the scope of this session.");
        return;
      }
      requests.push(fields);
      const response = await fetch(origin + url.pathname, {
        method: payload ? "POST" : req.method,
        headers: {
          authorization: req.headers.authorization ?? "",
          "content-type": "application/json",
        },
        body: JSON.stringify(payload),
      });
      const body = await response.text();
      onResponse?.(url.pathname, response.status, body);
      res.writeHead(response.status, {
        "content-type":
          response.headers.get("content-type") ?? "application/json",
      });
      res.end(body);
    } catch (error) {
      blocked.push(String(error));
      res.writeHead(400).end("Invalid request.");
    }
  });
  await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
  const { port } = proxy.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${port}`,
    endpoint: `http://127.0.0.1:${port}/graphql`,
    requests,
    blocked,
    close: () => new Promise<void>((resolve) => proxy.close(() => resolve())),
  };
}
