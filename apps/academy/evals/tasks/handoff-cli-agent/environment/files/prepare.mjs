import { writeFileSync } from "node:fs";
import pkg from "./package.json" with { type: "json" };
import manifest from "./powerhouse.manifest.json" with { type: "json" };

manifest.name = pkg.name = "@depot/handoff";
pkg.peerDependencies["@powerhousedao/clint"] =
  pkg.devDependencies["@powerhousedao/clint"];
writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n");
writeFileSync(
  "powerhouse.manifest.json",
  JSON.stringify(manifest, null, 2) + "\n",
);
