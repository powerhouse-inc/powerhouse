import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, inflateRawSync } from "node:zlib";

const ACADEMY_DIR = fileURLToPath(new URL("..", import.meta.url));

const VALE_VERSION = "3.29.0";
export const VALE_DIR = join(ACADEMY_DIR, "vale");
const VALE_CONFIG = join(VALE_DIR, ".vale.ini");

/** The release's SHA-256 sums, by asset platform. */
const VALE_SUMS: Record<string, string> = {
  "Linux_64-bit":
    "00356ae1bacd1160aa415664f3ed0d34ce9ef5319c61d31123a97366ea1a2f64",
  Linux_arm64:
    "ffff63b3aaf97ca3c7e0a0c5226a8ddf7c21f21f1695e40461b0037d2189ba74",
  "macOS_64-bit":
    "5c983d634074ea0a7a9b40e6450dff1035f2b406a3f79b130ec4cddd8ff14675",
  macOS_arm64:
    "62b0eb911aa9255ad4520afa5284d0b8a27f11eea5ffe40390a1eaaca9baab73",
  "Windows_64-bit":
    "5977efcb833248b69c870759c74d368cdaf8845103ac59b986cad1467affc1a0",
  Windows_arm64:
    "139641ed5ef31b6a4b05b93570aa1be4246e64816c55fe20724abd07821d2c7c",
};

export const GOOGLE_VERSION = "0.7.2";
const GOOGLE_URL = `https://github.com/errata-ai/Google/releases/download/v${GOOGLE_VERSION}/Google.zip`;
const GOOGLE_SUM =
  "c1f61ae1c4cee3f2c2ffb2912fbbdff48a02c0e47e114dfd6435b15438171d97";
/** Downloaded, not committed: `.gitignore` lists it. */
export const GOOGLE_DIR = join(VALE_DIR, "styles", "Google");

/** CI restores this folder, keyed on this file's hash. */
const CACHE_DIR = join(ACADEMY_DIR, "node_modules", ".cache", "vale");
const BIN_DIR = join(
  CACHE_DIR,
  `${VALE_VERSION}-${process.platform}-${process.arch}`,
);
const GOOGLE_ZIP = join(CACHE_DIR, `Google-${GOOGLE_VERSION}.zip`);
const GOOGLE_STAMP = join(GOOGLE_DIR, ".sha256");

const WINDOWS = process.platform === "win32";
const PINNED_BIN = join(BIN_DIR, WINDOWS ? "vale.exe" : "vale");
/** A local Vale binary to use instead of the download, such as for an offline machine. */
const localBin = () => process.env.VALE_BIN;
const USE_LOCAL = `install Vale ${VALE_VERSION} and set VALE_BIN to its path`;

function valeAsset() {
  const { platform, arch } = process;
  const os = { darwin: "macOS", linux: "Linux", win32: "Windows" }[
    platform as string
  ];
  const cpu = { x64: "64-bit", arm64: "arm64" }[arch as string];
  const key = `${os}_${cpu}`;
  if (!os || !cpu || !VALE_SUMS[key]) {
    throw new Error(
      `No pinned Vale ${VALE_VERSION} build for ${platform} ${arch}: ${USE_LOCAL}.`,
    );
  }
  return {
    url: `https://github.com/errata-ai/vale/releases/download/v${VALE_VERSION}/vale_${VALE_VERSION}_${key}.${WINDOWS ? "zip" : "tar.gz"}`,
    sum: VALE_SUMS[key],
  };
}

const sha256 = (data: Uint8Array) =>
  createHash("sha256").update(data).digest("hex");

/** Downloads `url` and checks its SHA-256. Gives up after `timeout` ms. */
export async function download(
  url: string,
  sum: string,
  timeout = 120_000,
): Promise<Buffer> {
  let data: Buffer;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeout) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    data = Buffer.from(await response.arrayBuffer());
  } catch (error) {
    const cause = error as Error & { cause?: Error };
    const reason =
      cause.name === "TimeoutError"
        ? `no answer in ${timeout / 1000} s`
        : (cause.cause?.message ?? cause.message);
    throw new Error(
      `Downloading ${url} failed (${reason}). The prose check needs it once: connect to the internet and run it again. For the Vale binary, you can instead ${USE_LOCAL}.`,
      { cause: error },
    );
  }
  const actual = sha256(data);
  if (actual !== sum) {
    throw new Error(
      `Checksum mismatch for ${url}: expected ${sum}, got ${actual}.`,
    );
  }
  console.error(`Downloaded ${url} (sha256 ${actual}, verified)`);
  return data;
}

/** The content of the regular file `name` in a tar archive. */
function untarFile(tar: Buffer, name: string): Buffer {
  for (let offset = 0; offset + 512 <= tar.length;) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const field = (start: number, length: number) =>
      header
        .subarray(start, start + length)
        .toString("utf-8")
        .replace(/\0.*$/s, "");
    const prefix = field(345, 155);
    const path = prefix ? `${prefix}/${field(0, 100)}` : field(0, 100);
    const size = Number.parseInt(field(124, 12).trim() || "0", 8);
    const type = field(156, 1) || "0";
    const start = offset + 512;
    if (type === "0" && path.replace(/^\.\//, "") === name) {
      return tar.subarray(start, start + size);
    }
    offset = start + Math.ceil(size / 512) * 512;
  }
  throw new Error(`The archive has no file named ${name}.`);
}

/** The files of a zip archive, by path. Directories are left out. */
function unzip(zip: Buffer): Map<string, Buffer> {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end === -1) throw new Error("Not a zip archive.");
  const count = zip.readUInt16LE(end + 10);
  let entry = zip.readUInt32LE(end + 16);
  const files = new Map<string, Buffer>();
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(entry) !== 0x02014b50) {
      throw new Error("Corrupt zip central directory.");
    }
    const method = zip.readUInt16LE(entry + 10);
    const compressedSize = zip.readUInt32LE(entry + 20);
    const nameLength = zip.readUInt16LE(entry + 28);
    const extraLength = zip.readUInt16LE(entry + 30);
    const commentLength = zip.readUInt16LE(entry + 32);
    const local = zip.readUInt32LE(entry + 42);
    const name = zip.toString("utf-8", entry + 46, entry + 46 + nameLength);
    entry += 46 + nameLength + extraLength + commentLength;
    if (name.endsWith("/")) continue;
    const dataStart =
      local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = zip.subarray(dataStart, dataStart + compressedSize);
    if (method === 0) files.set(name, Buffer.from(data));
    else if (method === 8) files.set(name, inflateRawSync(data));
    else throw new Error(`Unsupported zip compression method ${method}.`);
  }
  return files;
}

/** Writes through a temporary file and a rename, so a parallel run never reads half a file. */
function writeAtomic(path: string, data: Uint8Array, mode = 0o644) {
  mkdirSync(dirname(path), { recursive: true });
  const partial = `${path}.${process.pid}.partial`;
  writeFileSync(partial, data, { mode });
  renameSync(partial, path);
}

async function installBinary() {
  if (localBin() || existsSync(PINNED_BIN)) return;
  const { url, sum } = valeAsset();
  const archive = await download(url, sum);
  const binary = WINDOWS
    ? unzip(archive).get("vale.exe")
    : untarFile(gunzipSync(archive), "vale");
  if (!binary) throw new Error(`${url} has no vale.exe.`);
  writeAtomic(PINNED_BIN, binary, 0o755);
}

const googleInstalled = () =>
  existsSync(GOOGLE_STAMP) &&
  readFileSync(GOOGLE_STAMP, "utf-8").trim() === GOOGLE_SUM;

/**
 * Extracts the style into a staging folder and renames it into place, so a
 * parallel run sees either no style or the whole pinned one.
 */
async function installGoogle() {
  if (googleInstalled()) return;
  const cached = existsSync(GOOGLE_ZIP) ? readFileSync(GOOGLE_ZIP) : undefined;
  const zip =
    cached && sha256(cached) === GOOGLE_SUM
      ? cached
      : await download(GOOGLE_URL, GOOGLE_SUM);
  if (zip !== cached) writeAtomic(GOOGLE_ZIP, zip);
  const staging = `${GOOGLE_DIR}.${process.pid}.partial`;
  rmSync(staging, { recursive: true, force: true });
  for (const [name, data] of unzip(zip)) {
    const path = normalize(join(staging, name.replace(/^Google\//, "")));
    if (!name.startsWith("Google/") || !path.startsWith(staging + sep)) {
      throw new Error(`Unexpected path in the Google style zip: ${name}`);
    }
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, data);
  }
  writeFileSync(join(staging, ".sha256"), `${GOOGLE_SUM}\n`);
  if (!googleInstalled() && existsSync(GOOGLE_DIR)) {
    const stale = `${GOOGLE_DIR}.${process.pid}.stale`;
    renameSync(GOOGLE_DIR, stale);
    rmSync(stale, { recursive: true, force: true });
  }
  try {
    renameSync(staging, GOOGLE_DIR);
  } catch (error) {
    if (!googleInstalled()) throw error;
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

/** Downloads and verifies the pinned Vale binary and Google style, once. */
async function install() {
  await installBinary();
  await installGoogle();
}

let checkedLocal: string | undefined;

/** `VALE_BIN`, after checking it runs. Warns once when it isn't the pinned version. */
function localVale(bin: string): string {
  if (checkedLocal === bin) return bin;
  const result = spawnSync(bin, ["--version"], { encoding: "utf-8" });
  if (result.error || result.status !== 0) {
    throw new Error(
      `VALE_BIN is ${bin}, which doesn't run: ${result.error?.message ?? result.stderr}`,
    );
  }
  const version = /\d+\.\d+\.\d+/.exec(result.stdout)?.[0];
  if (version !== VALE_VERSION) {
    console.warn(
      `VALE_BIN is Vale ${version ?? "of an unknown version"}, not the pinned ${VALE_VERSION}. Its findings can differ from CI's.`,
    );
  }
  checkedLocal = bin;
  return bin;
}

const valeBin = () => {
  const local = localBin();
  return local ? localVale(local) : PINNED_BIN;
};

// `localVale` already ran VALE_BIN, which may be a command name on PATH.
const installed = () =>
  (localBin() ? !!valeBin() : existsSync(PINNED_BIN)) && googleInstalled();

/**
 * The Vale binary, installed first when it's missing: `VALE_BIN`, or the pinned
 * download. Checks run synchronously, so the download runs in a child process.
 */
export function ensureVale(): string {
  if (installed()) return valeBin();
  const child = spawnSync(
    process.execPath,
    [
      "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON",
      fileURLToPath(import.meta.url),
      "install",
    ],
    { stdio: ["ignore", "inherit", "inherit"] },
  );
  if (child.status !== 0 || !installed()) {
    throw new Error("Installing Vale failed; see the output above.");
  }
  return valeBin();
}

/** Runs the pinned Vale with the Academy config. */
export function runVale(args: string[], cwd = ACADEMY_DIR) {
  return spawnSync(ensureVale(), ["--config", VALE_CONFIG, ...args], {
    cwd,
    encoding: "utf-8",
    maxBuffer: 64 * 1024 * 1024,
  });
}

if (import.meta.main) {
  if (process.argv[2] !== "install") {
    throw new Error(
      "Usage: node verify/vale.ts install. To check the pages, run `pnpm verify:prose`.",
    );
  }
  try {
    await install();
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
}
