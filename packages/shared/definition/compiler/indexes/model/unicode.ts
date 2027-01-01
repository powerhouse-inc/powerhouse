import { ModelIndexError } from "./error.js";

// Ordered text and english-v1 use Unicode 16.0. Require matching case,
// normalization and property tables before using the host's fast path.
const compatible =
  "\u1c89\u{10d50}İΑΣ".toLowerCase() === "\u1c8a\u{10d70}i\u0307ας" &&
  "ß\u{10d70}".toUpperCase() === "SS\u{10d50}" &&
  "\ufb03\u{1ccd6}".normalize("NFKC") === "ffiA" &&
  /^\p{L}$/u.test("\u{10d70}");

// Unicode 17.0 additions that affect casing, NFKC or word boundaries.
// They were unassigned in 16.0 and break the surrounding casing context.
const additions =
  /((?:\u088f|\u0c5c|\u0cdc|[\u1acf-\u1add]|[\u1ae0-\u1aeb]|[\ua7ce-\ua7cf]|\ua7d2|\ua7d4|\ua7f1|[\u{10940}-\u{10959}]|[\u{10ec5}-\u{10ec7}]|[\u{10efa}-\u{10efb}]|[\u{11b60}-\u{11b67}]|[\u{11db0}-\u{11ddb}]|[\u{11de0}-\u{11de9}]|[\u{16ea0}-\u{16eb8}]|[\u{16ebb}-\u{16ed3}]|[\u{16ff2}-\u{16ff6}]|[\u{187f8}-\u{187ff}]|[\u{18d09}-\u{18d1e}]|[\u{18d80}-\u{18df2}]|[\u{1e6c0}-\u{1e6de}]|[\u{1e6e0}-\u{1e6f5}]|[\u{1e6fe}-\u{1e6ff}]|[\u{2b73a}-\u{2b73f}]|[\u{2cea2}-\u{2cead}]|[\u{323b0}-\u{33479}])+)/gu;

function lower(text: string): string {
  // U+0295 lost the Cased property in 17.0. Keep it cased on both sides
  // of a contextual final sigma, including across case-ignorable marks.
  if (text.includes("ʕ") && text.includes("Σ")) {
    return text.replaceAll("ʕ", "aʕa").toLowerCase().replaceAll("aʕa", "ʕ");
  }
  return text.toLowerCase();
}

function convert(value: string, convertRun: (text: string) => string): string {
  if (!compatible && /\P{ASCII}/u.test(value)) {
    throw new ModelIndexError(
      "CAPABILITY",
      "The evaluator needs Unicode 16.0 compatible text tables.",
    );
  }
  return value
    .split(additions)
    .map((run, i) => (i % 2 ? run : convertRun(run)))
    .join("");
}

export function indexLowercase(value: string): string {
  return convert(value, lower);
}

export function indexUppercase(value: string): string {
  return convert(value, (text) =>
    text
      .toUpperCase()
      .replaceAll("\ua7d2", "\ua7d3")
      .replaceAll("\ua7d4", "\ua7d5"),
  );
}

export function indexSearchText(value: string): string {
  return indexLowercase(value.replaceAll(additions, " ").normalize("NFKC"));
}
