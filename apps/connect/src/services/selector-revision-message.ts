/** Index errors can cross package copies in Studio and installed bundles. */
export function selectorRevisionMessage(error: unknown): string | undefined {
  if (
    !(error instanceof Error) ||
    !("code" in error) ||
    error.code !== "PH-DM-INDEX-REVISION" ||
    !("path" in error) ||
    !Array.isArray(error.path)
  )
    return;
  const path: readonly unknown[] = error.path;
  const [model, version, name, slot, revision] = path;
  if (
    typeof model !== "string" ||
    typeof version !== "number" ||
    typeof name !== "string" ||
    slot !== "select" ||
    typeof revision !== "number"
  )
    return;
  return `Couldn’t load ${model}@${version}.${name} at revision ${revision}. Use the selector approved by this store or save the change with a higher revision.`;
}
