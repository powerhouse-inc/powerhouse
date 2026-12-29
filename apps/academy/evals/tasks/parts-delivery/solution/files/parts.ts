export function isPartCode(value: unknown): boolean {
  return typeof value === "string" && /^P-[0-9]{5}$/.test(value);
}
