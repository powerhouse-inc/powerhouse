import { writeFileSync } from "node:fs";
import pkg from "../package.json" with { type: "json" };
import manifest from "../powerhouse.manifest.json" with { type: "json" };

// The supplied processor uses the host's database handle without importing Kysely.
delete pkg.devDependencies.kysely;
delete pkg.peerDependencies.kysely;
manifest.name = pkg.name = "@depot/billing";
pkg.version = "1.0.0";
pkg.files.push(
  "/hosts/switchboard",
  "/powerhouse.config.json",
  "/powerhouse.manifest.json",
  "/docker/billing-entrypoint.sh",
);
pkg.scripts["billing:package"] = "ph-cli build";
writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n");
writeFileSync(
  "powerhouse.manifest.json",
  JSON.stringify(manifest, null, 2) + "\n",
);
