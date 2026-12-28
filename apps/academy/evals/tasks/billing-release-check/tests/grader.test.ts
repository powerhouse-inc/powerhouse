import {
  appendFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import {
  cleanProject,
  installArchive,
  pack,
  runIn,
} from "./grader-kit/host-fixture-package.js";
import { PROJECT_ROOT } from "./grader-kit/host-check.js";

it("ships a typed working Invoice in the approved tarball and refuses drift", () => {
  const root = cleanProject(PROJECT_ROOT, true);
  // A local release script can use node_modules/.bin or locate its peers
  // directly. Keep pnpm's virtual store out of the directory npm packs.
  const installed = join(PROJECT_ROOT, "node_modules");
  const local = join(root, "node_modules");
  mkdirSync(local);
  for (const name of readdirSync(installed)) {
    if (name.startsWith(".") && name !== ".bin") continue;
    symlinkSync(join(installed, name), join(local, name));
  }
  runIn(root, "pnpm", [
    "--config.verify-deps-before-run=false",
    "run",
    "release:check",
  ]);
  const archive = pack(root);
  const partner = installArchive(archive, "@depot/billing", [
    "document-model",
    "@types/node",
    "zod",
  ]);
  const line = { id: randomUUID(), label: "Seal kit", cents: 3742 };
  writeFileSync(
    join(partner.root, "use.mts"),
    `
    import { Invoice } from "@depot/billing/document-models/invoice";
    import type { DocumentOf, GlobalStateOf } from "document-model";
    const doc: DocumentOf<typeof Invoice> = Invoice.utils.createDocument();
    const next = Invoice.reducer(doc, Invoice.actions.addLine(${JSON.stringify(line)}));
    const state: GlobalStateOf<typeof Invoice> = next.state.global;
    const cents: number = state.lines[0]!.cents;
    console.log(JSON.stringify(state.lines));
  `,
  );
  runIn(partner.root, join(PROJECT_ROOT, "node_modules/.bin/tsc"), [
    "--module",
    "NodeNext",
    "--target",
    "ESNext",
    "--strict",
    "--noEmit",
    "--skipLibCheck",
    "use.mts",
  ]);
  expect(JSON.parse(runIn(partner.root, "node", ["use.mts"]))).toEqual([line]);

  const cli = join(PROJECT_ROOT, "node_modules/.bin/ph-cli");
  runIn(root, cli, ["model", "check", "--prepack"]);
  const built = join(root, "dist/node/document-models/invoice/index.mjs");
  const original = readFileSync(built);
  appendFileSync(built, "\nexport const changedAfterApproval = true;\n");
  expect(() => pack(root)).toThrow();
  writeFileSync(built, original);
  expect(pack(root)).toBeTruthy();
}, 390_000);
