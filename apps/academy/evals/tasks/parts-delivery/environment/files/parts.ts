export function isPartCode(value: unknown): boolean {
  return typeof value === "string" && value.startsWith("P-");
}
