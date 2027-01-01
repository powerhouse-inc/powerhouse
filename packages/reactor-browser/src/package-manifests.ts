import type {
  DocumentModelModule,
  UpgradeManifest,
} from "@powerhousedao/shared/document-model";

export type AnyUpgradeManifest = UpgradeManifest<readonly number[]>;

export function hasModelIndexes(models: readonly DocumentModelModule[]) {
  return models.some((model) => Object.keys(model.indexes ?? {}).length > 0);
}

export function isUpgradeManifest(value: unknown): value is AnyUpgradeManifest {
  return (
    typeof value === "object" &&
    value !== null &&
    "documentType" in value &&
    typeof value.documentType === "string" &&
    value.documentType.trim().length > 0 &&
    "upgrades" in value &&
    typeof value.upgrades === "object" &&
    value.upgrades !== null
  );
}

/** A malformed legacy entry does not prevent unrelated models from loading.
 * A managed replacement must validate before retiring the previous catalog. */
export function packageManifests(value: unknown, managed: boolean) {
  const manifests: AnyUpgradeManifest[] = [];
  function invalid(message: string) {
    const error = new Error(message);
    if (managed) throw error;
    console.error("Failed to register upgrade manifest:", error);
  }
  if (value === undefined) return manifests;
  if (!Array.isArray(value)) {
    invalid("Expected an array of upgrade manifests");
    return manifests;
  }
  for (const item of value) {
    if (isUpgradeManifest(item)) manifests.push(item);
    else invalid("Upgrade manifest requires a documentType and upgrades");
  }
  return manifests;
}
