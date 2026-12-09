import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ALL_POWERHOUSE_DEPENDENCIES } from "../../constants.js";

const ROUTER = "@tanstack/react-router";
const ROUTER_DIR = `./node_modules/${ROUTER}/`;
const MARKER =
  "// ph use-local: linked Connect routes share the project's router types.";
const OPTION = "allowImportingTsExtensions";
const OPTION_MARKER =
  "// ph use-local: TypeScript 5 and 6 need this to read the router mapping.";

const PRINT_WIDTH = 80;

const DEPENDENCY_FIELDS = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
] as const;

type Manifest = Partial<
  Record<
    (typeof DEPENDENCY_FIELDS)[number],
    Partial<Record<string, string>> | undefined
  >
>;

/** Whether any Powerhouse dependency of the project is a `link:`. */
function hasLinkedPowerhouseDependency(manifest: Manifest) {
  return DEPENDENCY_FIELDS.some((field) =>
    Object.entries(manifest[field] ?? {}).some(
      ([name, spec]) =>
        ALL_POWERHOUSE_DEPENDENCIES.includes(name) && spec?.startsWith("link:"),
    ),
  );
}

/**
 * Maps `@tanstack/react-router` to the project's own copy in its tsconfig.json
 * while a Powerhouse dependency is linked, and removes that mapping once none
 * is.
 *
 * A linked Connect resolves the router from the checkout. When both copies
 * have one version, TypeScript keeps whichever it loads first, and the route
 * tree's `FileRoutesByPath` augmentation reaches Connect's route files only if
 * that is the project's; with two versions, it never does. The mapping gives
 * every file the project's copy, as Vite's `dedupe` does at runtime.
 *
 * It names the copy's ESM entry with a `.ts` extension, a file that does not
 * exist. TypeScript takes the `.d.ts` beside it. vitest and Vite, which read
 * tsconfig paths too, find nothing there and resolve the router as before:
 * they would load a `.d.ts` named directly, and a `.js` would hide the types
 * from TypeScript. Only a mapping to such a `.ts` in the router's folder is ph
 * use-local's; any other is the project's and is never changed.
 *
 * TypeScript 5 and 6, which editors bundle, fail with "Debug Failure" on a
 * bare import resolved through a `.ts` path unless `allowImportingTsExtensions`
 * is set, so the mapping comes with that option, under its own marker. It is
 * added only where the file sets `noEmit` or `emitDeclarationOnly`, which the
 * option requires.
 *
 * Advisory: a failure is a warning, never an error of the calling command.
 */
export function syncLinkedRouterTypes(projectDir: string, manifest: Manifest) {
  try {
    syncTsconfig(projectDir, manifest);
  } catch (error) {
    console.warn(
      `⚠ tsconfig.json was not updated for ${ROUTER}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function syncTsconfig(projectDir: string, manifest: Manifest) {
  const file = path.join(projectDir, "tsconfig.json");
  if (!existsSync(file)) return;
  const original = readFileSync(file, "utf8");
  let options: JsoncObject | undefined;
  try {
    options = optionsOf(original);
  } catch {
    console.warn(`⚠ tsconfig.json could not be read; ${ROUTER} is not mapped.`);
    return;
  }
  const paths = objectMember(options, "paths");
  const existing = paths && member(paths, ROUTER);
  const ownTarget = existing && ownTargetOf(projectDir, existing);
  if (existing && !ownTarget) return;
  let text = original;
  if (!hasLinkedPowerhouseDependency(manifest)) {
    if (paths && existing) text = withoutMember(text, paths, existing, MARKER);
    text = withoutOwnOption(text);
    if (text !== original) {
      writeFileSync(file, text);
      console.log(
        `Removed the ${ROUTER} mapping ph use-local added to tsconfig.json.`,
      );
    }
    return;
  }
  const target = routerTarget(projectDir);
  if (target === undefined || target === SHIPS_TYPESCRIPT) {
    if (!existing) {
      console.warn(
        target === SHIPS_TYPESCRIPT
          ? `⚠ ${ROUTER} ships its entry as TypeScript, so tsconfig.json does not map it. A linked Connect's routes may not type-check.`
          : `⚠ ${ROUTER} is not installed, so tsconfig.json does not map it. Run ph use-local again after installing.`,
      );
    }
    return;
  }
  if (target !== ownTarget) {
    if (!paths) {
      // Paths written here would replace those of an extended config.
      console.warn(
        `⚠ tsconfig.json has no compilerOptions.paths. Add "${ROUTER}": ["${target}"] to its paths so a linked Connect's routes type-check.`,
      );
      return;
    }
    if (existing) text = withoutMember(text, paths, existing, MARKER);
    const next = objectMember(optionsOf(text), "paths")!;
    text = withMember(text, next, routerEntry(target), MARKER);
  }
  text = withOwnOption(text);
  if (text === original) return;
  writeFileSync(file, text);
  console.log(`Mapped ${ROUTER} to the project's copy in tsconfig.json.`);
}

/** `compilerOptions` of a tsconfig.json, if it is an object. */
function optionsOf(text: string) {
  const root = scanJsonc(text);
  return objectMember(
    root.kind === "object" ? root : undefined,
    "compilerOptions",
  );
}

function objectMember(object: JsoncObject | undefined, key: string) {
  const value = object && member(object, key)?.value;
  return value?.kind === "object" ? value : undefined;
}

/** Adds `allowImportingTsExtensions` under its marker, unless the project set
 * it itself or the file sets neither `noEmit` nor `emitDeclarationOnly`
 * (TypeScript rejects the option then, TS5096). */
function withOwnOption(text: string) {
  const options = optionsOf(text)!;
  if (member(options, OPTION)) return text;
  const isTrue = (key: string) => {
    const value = member(options, key)?.value;
    return (
      value?.kind === "other" && text.slice(value.start, value.end) === "true"
    );
  };
  if (!isTrue("noEmit") && !isTrue("emitDeclarationOnly")) return text;
  return withMember(text, options, () => `"${OPTION}": true`, OPTION_MARKER);
}

/** Removes `allowImportingTsExtensions` when its marker shows it is ours. */
function withoutOwnOption(text: string) {
  const options = optionsOf(text);
  const option = options && member(options, OPTION);
  return option && markerOf(text, options, option, OPTION_MARKER) >= 0
    ? withoutMember(text, options, option, OPTION_MARKER)
    : text;
}

/** The member's target when it is ph use-local's: one `.ts` in the router's
 * folder that does not exist. The router ships other `.ts` files, which a
 * project may map itself. */
function ownTargetOf(projectDir: string, entry: JsoncMember) {
  const { value } = entry;
  if (value.kind !== "array" || value.items.length !== 1) return undefined;
  const [target] = value.items;
  return target.kind === "string" &&
    target.value.startsWith(ROUTER_DIR) &&
    target.value.endsWith(".ts") &&
    !target.value.endsWith(".d.ts") &&
    !existsSync(path.join(projectDir, target.value))
    ? target.value
    : undefined;
}

type RouterManifest = {
  types?: unknown;
  typings?: unknown;
  exports?: { "."?: { import?: { types?: unknown }; types?: unknown } };
};

const SHIPS_TYPESCRIPT = Symbol("ships TypeScript");

/** The mapping's target: the installed router's ESM entry with a `.ts`
 * extension. Undefined unless its `.d.ts` exists; SHIPS_TYPESCRIPT when the
 * `.ts` exists too. */
function routerTarget(projectDir: string) {
  const dir = path.join(projectDir, "node_modules", ROUTER);
  let manifest: RouterManifest;
  try {
    manifest = JSON.parse(
      readFileSync(path.join(dir, "package.json"), "utf8"),
    ) as RouterManifest;
  } catch {
    return undefined;
  }
  const dot = manifest.exports?.["."];
  const types = [
    dot?.import?.types,
    dot?.types,
    manifest.types,
    manifest.typings,
  ].find((t): t is string => typeof t === "string" && t.endsWith(".d.ts"));
  if (!types || !existsSync(path.join(dir, types))) return undefined;
  const entry = types.slice(0, -".d.ts".length).replace(/^\.\//, "");
  if (existsSync(path.join(dir, `${entry}.ts`))) return SHIPS_TYPESCRIPT;
  return `${ROUTER_DIR}${entry}.ts`;
}

/** The router's mapping, as oxfmt lays it out at the template's print width. */
const routerEntry =
  (target: string): Entry =>
  (indent, trailingComma, eol) => {
    const key = `${JSON.stringify(ROUTER)}: [`;
    const oneLine = `${key}${JSON.stringify(target)}]`;
    return indent.length + oneLine.length + (trailingComma ? 1 : 0) <=
      PRINT_WIDTH
      ? oneLine
      : `${key}${eol}${indent}  ${JSON.stringify(target)}${eol}${indent}]`;
  };

/** Where `marker` sits between the previous member and `entry`; -1 when it
 * is not there. */
function markerOf(
  text: string,
  object: JsoncObject,
  entry: JsoncMember,
  marker: string,
) {
  const index = object.members.indexOf(entry);
  const previous = index > 0 ? object.members[index - 1] : undefined;
  const gapStart = previous ? (previous.comma ?? previous.end) : object.start;
  const at = text.lastIndexOf(marker, entry.start);
  return at > gapStart ? at : -1;
}

const lineStart = (text: string, pos: number) =>
  text.lastIndexOf("\n", pos - 1) + 1;
const blankBefore = (text: string, pos: number) =>
  !text.slice(lineStart(text, pos), pos).trim();
const indentOf = (text: string, pos: number) =>
  /^[ \t]*/.exec(text.slice(lineStart(text, pos), pos))![0];

/** After the blanks and block comments at `pos`. */
function afterBlockComments(text: string, pos: number) {
  let i = pos;
  for (;;) {
    while (text[i] === " " || text[i] === "\t") i++;
    if (!text.startsWith("/*", i)) return i;
    const close = text.indexOf("*/", i + 2);
    if (close < 0) return i;
    i = close + 2;
  }
}

/** Where the line `pos` is on ends (before its line break), when the rest of
 * it is only blanks and comments, a block comment running on to later lines
 * included; else `pos`. */
function endOfLine(text: string, pos: number) {
  let i = afterBlockComments(text, pos);
  if (text.startsWith("//", i)) {
    const newline = text.indexOf("\n", i);
    i = newline < 0 ? text.length : newline;
    if (text[i - 1] === "\r") i--;
  }
  return i === text.length ||
    text.startsWith("\n", i) ||
    text.startsWith("\r\n", i)
    ? i
    : pos;
}

type Entry = (indent: string, trailingComma: boolean, eol: string) => string;

/** `object` with `entry` after its last member, under `marker`. */
function withMember(
  text: string,
  object: JsoncObject,
  entryOf: Entry,
  marker: string,
) {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const last = object.members.at(-1);
  const outer = indentOf(text, object.start);
  const indent = last ? indentOf(text, last.start) : `${outer}  `;
  const trailing = last?.comma !== undefined;
  const entry = entryOf(indent, trailing, eol);
  if (!last) {
    const open = object.start + 1;
    const close = object.end - 1;
    const block = `${eol}${indent}${marker}${eol}${indent}${entry}`;
    return text.slice(open, close).trim()
      ? text.slice(0, open) + block + text.slice(open)
      : `${text.slice(0, open)}${block}${eol}${outer}${text.slice(close)}`;
  }
  const at = endOfLine(text, trailing ? last.comma! + 1 : last.end);
  const block = `${eol}${indent}${marker}${eol}${indent}${entry}${trailing ? "," : ""}`;
  const withEntry = text.slice(0, at) + block + text.slice(at);
  if (trailing) return withEntry;
  // After the previous member's block comments, as oxfmt places it.
  const comma = Math.min(afterBlockComments(text, last.end), at);
  const end = text.slice(last.end, comma).trimEnd().length + last.end;
  return `${withEntry.slice(0, end)},${withEntry.slice(end)}`;
}

function withoutMember(
  text: string,
  object: JsoncObject,
  entry: JsoncMember,
  markerText: string,
) {
  const index = object.members.indexOf(entry);
  const previous = index > 0 ? object.members[index - 1] : undefined;
  const marker = markerOf(text, object, entry, markerText);
  let start = marker >= 0 ? marker : entry.start;
  if (blankBefore(text, start)) start = lineStart(text, start);
  let end = entry.comma !== undefined ? entry.comma + 1 : entry.end;
  if (start === lineStart(text, start)) {
    // A whole line, with any comment after the entry and its line break.
    const lineEnd = endOfLine(text, end);
    if (text.startsWith("\r\n", lineEnd)) end = lineEnd + 2;
    else if (text.startsWith("\n", lineEnd)) end = lineEnd + 1;
    else if (lineEnd === text.length) end = lineEnd;
  }
  const rest =
    text.slice(object.start + 1, start) + text.slice(end, object.end - 1);
  if (!rest.trim()) {
    // Nothing else in the object: back to `{}`, as oxfmt writes it.
    return text.slice(0, object.start + 1) + text.slice(object.end - 1);
  }
  const isLast = index === object.members.length - 1;
  if (isLast && entry.comma === undefined && previous?.comma !== undefined) {
    // The previous member's separator would be left as a trailing comma.
    return (
      text.slice(0, previous.comma) +
      text.slice(previous.comma + 1, start) +
      text.slice(end)
    );
  }
  return text.slice(0, start) + text.slice(end);
}

type JsoncValue =
  | JsoncObject
  | { kind: "array"; start: number; end: number; items: JsoncValue[] }
  | { kind: "string"; start: number; end: number; value: string }
  | { kind: "other"; start: number; end: number };
type JsoncObject = {
  kind: "object";
  start: number;
  end: number;
  members: JsoncMember[];
};
type JsoncMember = {
  key: string;
  start: number;
  end: number;
  value: JsoncValue;
  /** The comma after the value, if any. */
  comma?: number;
};

function member(object: JsoncObject, key: string) {
  return object.members.find((m) => m.key === key);
}

/** Positions of a JSONC document's values: JSON with comments and trailing
 * commas, as tsconfig.json allows. Throws on malformed input. */
function scanJsonc(text: string): JsoncValue {
  let i = 0;
  const fail = (): never => {
    throw new Error(`Unexpected input at ${i}`);
  };
  const skip = () => {
    for (;;) {
      if (/\s/.test(text[i] ?? "")) i++;
      else if (text.startsWith("//", i)) {
        const end = text.indexOf("\n", i);
        i = end < 0 ? text.length : end;
      } else if (text.startsWith("/*", i)) {
        const end = text.indexOf("*/", i + 2);
        if (end < 0) fail();
        i = end + 2;
      } else return;
    }
  };
  const string = () => {
    const start = i++;
    while (i < text.length && text[i] !== '"') i += text[i] === "\\" ? 2 : 1;
    if (text[i] !== '"') fail();
    i++;
    return JSON.parse(text.slice(start, i)) as string;
  };
  const value = (): JsoncValue => {
    skip();
    const start = i;
    if (text[i] === "{") {
      i++;
      const members: JsoncMember[] = [];
      for (skip(); text[i] !== "}"; skip()) {
        if (text[i] !== '"') fail();
        const keyStart = i;
        const key = string();
        skip();
        if (text[i++] !== ":") fail();
        const v = value();
        const entry: JsoncMember = {
          key,
          start: keyStart,
          end: v.end,
          value: v,
        };
        members.push(entry);
        skip();
        if (text[i] === ",") entry.comma = i++;
        else if (text[i] !== "}") fail();
      }
      return { kind: "object", start, end: ++i, members };
    }
    if (text[i] === "[") {
      i++;
      const items: JsoncValue[] = [];
      for (skip(); text[i] !== "]"; skip()) {
        items.push(value());
        skip();
        if (text[i] === ",") i++;
        else if (text[i] !== "]") fail();
      }
      return { kind: "array", start, end: ++i, items };
    }
    if (text[i] === '"')
      return { kind: "string", start, value: string(), end: i };
    while (i < text.length && !/[\s,\]}/]/.test(text[i])) i++;
    if (i === start) fail();
    return { kind: "other", start, end: i };
  };
  const root = value();
  skip();
  if (i !== text.length) fail();
  return root;
}
