import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { expect } from "vitest";
import { z } from "zod";
import { packRelease } from "../src/services/release/pack.js";

const manifest = z.object({
  name: z.string(),
  dependencies: z.record(z.string(), z.string()),
  peerDependencies: z.record(z.string(), z.string()).optional(),
});

// Keep the SDK packages outside the workspace so their devDependencies and
// source conditions cannot make a broken declaration import appear valid.
export function checkIndexReader(root: string, source: string) {
  const reader = join(dirname(root), "reader");
  const modules = join(reader, "node_modules");
  const cli = join(import.meta.dirname, "..");
  const packages = join(cli, "../../packages");
  const sdk = [
    "shared",
    "document-model",
    "reactor",
    "reactor-drive",
    "reactor-group",
    "reactor-api",
  ].map((folder) => {
    const dir = join(packages, folder);
    const path = join(dir, "package.json");
    const pkg = manifest.parse(JSON.parse(readFileSync(path, "utf8")));
    const installed = join(modules, pkg.name);
    mkdirSync(installed, { recursive: true });
    cpSync(path, join(installed, "package.json"));
    cpSync(join(dir, "dist"), join(installed, "dist"), { recursive: true });
    return { dir, pkg };
  });
  function link(dir: string, name: string) {
    const target = join(modules, name);
    const dependency = join(dir, "node_modules", name);
    if (existsSync(target) || !existsSync(dependency)) return;
    mkdirSync(dirname(target), { recursive: true });
    symlinkSync(realpathSync.native(dependency), target, "junction");
  }
  for (const { dir, pkg } of sdk) {
    for (const name of Object.keys({
      ...pkg.dependencies,
      ...pkg.peerDependencies,
    })) {
      link(dir, name);
    }
  }
  link(cli, "@types/node");
  const packed = packRelease(root);
  try {
    for (const [path, bytes] of packed.files) {
      const dest = join(modules, packed.manifest.name, path);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, bytes);
    }
  } finally {
    packed.dispose();
  }
  writeFileSync(
    join(reader, "package.json"),
    JSON.stringify({ type: "module" }),
  );
  writeFileSync(join(reader, "read.ts"), source);
  writeFileSync(
    join(reader, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        target: "ES2022",
        module: "NodeNext",
        strict: true,
        skipLibCheck: false,
        noEmit: true,
        types: ["node"],
      },
      files: ["read.ts"],
    }),
  );
  const check = spawnSync(
    process.execPath,
    [join(root, "node_modules/.bin/tsc.mjs"), "-p", "."],
    { cwd: reader, encoding: "utf8" },
  );
  if (check.error) throw check.error;
  expect(check.status, check.stdout + check.stderr).toBe(0);
}
