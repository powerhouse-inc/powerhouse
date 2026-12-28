import { writeFileSync } from "node:fs";
import { solidPng } from "@powerhousedao/desktop";
import pkg from "../package.json" with { type: "json" };

writeFileSync("branding/depot.png", solidPng(1024, [9, 106, 108, 255]));
pkg.scripts["field:build"] = "ph-cli build";
pkg.scripts["field:start"] = "ph-cli run desktop";
writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n");
