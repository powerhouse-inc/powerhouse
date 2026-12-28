import { useSupportedDocumentTypesInReactor } from "@powerhousedao/reactor-browser";

export function useAvailableDocumentTypes(): string[] {
  return [...new Set(useSupportedDocumentTypesInReactor())];
}
