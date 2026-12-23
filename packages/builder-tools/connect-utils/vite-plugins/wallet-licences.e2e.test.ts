import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { build } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { walletConnectStubPlugin } from "./walletconnect-stub.js";

/**
 * Licences Connect may ship. Every bundled package must have one of them (or
 * an SPDX expression of them), read from its own `license` field, else from
 * its licence file. Anything else, or nothing at all, would follow every
 * Connect build and could keep Powerhouse from offering Connect under a
 * licence of its choice (a commercial one beside the AGPL). Judged per
 * version: ua-parser-js 1.x (MIT) passes, 2.x (AGPL-3.0-or-later) does not.
 */
const OPEN_LICENCES = new Set([
  "MIT",
  "MIT-0",
  "ISC",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "0BSD",
  "MPL-2.0",
  "CC0-1.0",
  "CC-BY-4.0",
  "Unlicense",
  "BlueOak-1.0.0",
  "Zlib",
  "Python-2.0",
  "WTFPL",
]);

/** A licence file with no `license` field counts as open if it reads as one. */
const OPEN_LICENCE_TEXT =
  /MIT License|Apache License|BSD|ISC License|Permission is hereby granted|Mozilla Public License|The Unlicense|CC0/i;

const OPEN_FILE = "(open licence file)";

/** Whether an SPDX expression allows shipping: OR needs one side, AND both. */
export function isOpenLicence(expression: string): boolean {
  if (expression === OPEN_FILE) return true;
  const bare = expression.replace(/[()]/g, "").trim();
  if (/\sOR\s/i.test(bare)) return bare.split(/\sOR\s/i).some(isOpenLicence);
  if (/\sAND\s/i.test(bare)) {
    return bare.split(/\sAND\s/i).every(isOpenLicence);
  }
  return OPEN_LICENCES.has(bare);
}

interface BundledPackage {
  name: string;
  version: string;
  licence: string;
}

const packageCache = new Map<string, BundledPackage | undefined>();

/** The package a bundled module belongs to, read from its package.json. */
function packageOf(moduleId: string): BundledPackage | undefined {
  if (!/[\\/]node_modules[\\/]/.test(moduleId)) return undefined;
  let dir = dirname(moduleId);
  while (/[\\/]node_modules[\\/]/.test(dir)) {
    if (packageCache.has(dir)) return packageCache.get(dir);
    const manifest = join(dir, "package.json");
    if (existsSync(manifest)) {
      const json = JSON.parse(readFileSync(manifest, "utf8")) as {
        name?: string;
        version?: string;
        license?: unknown;
        licenses?: unknown;
      };
      // Nested package.json files (a "type" marker, or a subpath entry such
      // as libphonenumber-js/min) lack a name or version: keep walking up.
      if (json.name && json.version) {
        const found: BundledPackage = {
          name: json.name,
          version: json.version,
          licence: licenceOf(dir, json.license ?? json.licenses),
        };
        packageCache.set(dir, found);
        return found;
      }
    }
    dir = dirname(dir);
  }
  return undefined;
}

function licenceOf(dir: string, field: unknown): string {
  if (typeof field === "string" && field.trim() !== "") return field.trim();
  // Legacy forms: { type } or [{ type }, ...] (each an alternative).
  const types = (Array.isArray(field) ? field : [field])
    .map((entry) => (entry as { type?: unknown } | null)?.type)
    .filter((type): type is string => typeof type === "string");
  if (types.length > 0) return types.join(" OR ");
  const file = readdirSync(dir).find((name) => /^licen[cs]e/i.test(name));
  if (!file) return "(no licence)";
  const head = readFileSync(join(dir, file), "utf8").slice(0, 600);
  return OPEN_LICENCE_TEXT.test(head)
    ? OPEN_FILE
    : "(unrecognised licence file)";
}

// Inside cwd, like pwa.e2e.test.ts, so Vite accepts the entry path, and under
// node_modules so the scratch directory stays git-ignored.
const TMP_PARENT = join(process.cwd(), "node_modules");

// The wallet sign-in Connect offers: what its adapter descriptors load.
const ENTRY = `
export * as wallet from "@renown/sdk/wallet/rainbow/factory";
export * as privy from "@renown/sdk/wallet/privy/factory";
`;

describe("the wallet sign-in a Connect build ships", () => {
  let root: string;
  let bundled: string[];

  beforeAll(async () => {
    root = mkdtempSync(join(TMP_PARENT, ".wallet-licences-"));
    const entry = join(root, "entry.js");
    writeFileSync(entry, ENTRY);
    const result = await build({
      root,
      configFile: false,
      logLevel: "silent",
      plugins: [walletConnectStubPlugin()],
      build: {
        write: false,
        minify: false,
        lib: { entry, formats: ["es"] },
        rollupOptions: {
          external: [/^react(-dom)?($|\/)/],
        },
      },
    });
    const outputs = Array.isArray(result) ? result : [result];
    bundled = outputs.flatMap((output) =>
      "output" in output
        ? output.output.flatMap((file) =>
            file.type === "chunk" ? file.moduleIds : [],
          )
        : [],
    );
  }, 300_000);

  afterAll(() => {
    if (root) rmSync(root, { recursive: true, force: true });
  });

  it("bundles both adapters", () => {
    expect(bundled.some((id) => id.includes("@privy-io"))).toBe(true);
    expect(bundled.some((id) => /[\\/]wagmi[\\/]/.test(id))).toBe(true);
  });

  it("contains only open-source-licensed packages", () => {
    const offenders = new Set<string>();
    for (const id of bundled) {
      const found = packageOf(id);
      if (found && !isOpenLicence(found.licence)) {
        offenders.add(`${found.name}@${found.version}: ${found.licence}`);
      }
    }
    expect([...offenders].sort()).toEqual([]);
  });

  it("contains no WalletConnect, Reown or MetaMask SDK code", () => {
    const names = new Set(
      bundled.map((id) => packageOf(id)?.name).filter(Boolean),
    );
    expect(
      [...names].filter((name) =>
        /^@walletconnect\/|^@reown\/|^@metamask\/sdk/.test(name as string),
      ),
    ).toEqual([]);
  });
});
