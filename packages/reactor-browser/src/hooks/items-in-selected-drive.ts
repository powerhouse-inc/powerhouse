import type {
  FileNode,
  FolderNode,
  Node,
} from "@powerhousedao/shared/document-drive";
import type { PHDocument } from "@powerhousedao/shared/document-model";
import { isFileNodeKind, isFolderNodeKind } from "../utils/nodes.js";
import { useDocumentsByIds } from "./document-by-id.js";
import { useDriveNodes } from "./drive-nodes.js";
import { useSelectedDriveId } from "./selected-drive.js";

/** Returns the nodes in the selected drive. */
export function useNodesInSelectedDrive(): Node[] | undefined {
  return useDriveNodes(useSelectedDriveId());
}

/** Returns the file nodes in the selected drive. */
export function useFileNodesInSelectedDrive(): FileNode[] | undefined {
  const nodes = useNodesInSelectedDrive();
  return nodes?.filter((n) => isFileNodeKind(n));
}

/** Returns the folder nodes in the selected drive. */
export function useFolderNodesInSelectedDrive(): FolderNode[] | undefined {
  const nodes = useNodesInSelectedDrive();
  return nodes?.filter((n) => isFolderNodeKind(n));
}

/** Returns the documents in the selected drive. */
export function useDocumentsInSelectedDrive(): PHDocument[] | undefined {
  const fileNodes = useFileNodesInSelectedDrive();
  const fileNodeIds = fileNodes?.map((node) => node.id);
  return useDocumentsByIds(fileNodeIds);
}
