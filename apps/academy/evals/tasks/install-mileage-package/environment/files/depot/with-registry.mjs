import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";

const [command, ...args] = process.argv.slice(2);
if (!command)
  throw Error("Usage: node depot/with-registry.mjs <command> [arguments]");
const name = "@fleet/mileage";
const registry = "http://127.0.0.1:4873";
const versions = {};
const archives = new Map();
for (const version of ["2.3.1", "2.4.0"]) {
  const file = "fleet-mileage-" + version + ".tgz";
  const path = new URL(file, import.meta.url);
  const bytes = readFileSync(path);
  const metadata = JSON.parse(
    execFileSync("tar", ["-xOf", path.pathname, "package/package.json"]),
  );
  const route = "/" + name + "/-/" + file;
  versions[version] = {
    ...metadata,
    dist: {
      tarball: registry + route,
      integrity:
        "sha512-" + createHash("sha512").update(bytes).digest("base64"),
    },
  };
  archives.set(route, bytes);
}

const server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, registry).pathname);
  if (path === "/" + name) {
    response.setHeader("content-type", "application/json");
    response.end(
      JSON.stringify({ name, versions, "dist-tags": { latest: "2.4.0" } }),
    );
  } else if (archives.has(path)) {
    response.setHeader("content-type", "application/octet-stream");
    response.end(archives.get(path));
  } else {
    response.writeHead(404).end();
  }
});
server.listen(4873, "127.0.0.1", () => {
  const child = spawn(command, args, {
    stdio: "inherit",
    env: {
      ...process.env,
      PH_REGISTRY_URL: registry,
      npm_config_offline: "false",
      npm_config_fetch_retries: "0",
    },
  });
  child.on("error", (error) => console.error(error.message));
  child.on("close", (status) => {
    process.exitCode = status ?? 1;
    server.close();
  });
});
