import { writeFileSync } from "node:fs";
import pkg from "./package.json" with { type: "json" };

delete pkg.exports["./cli"];
writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n");
