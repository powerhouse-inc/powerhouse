import {
  isFileNodeKind,
  isFolderNodeKind,
  useNodesInSelectedDriveOrFolder,
  useParentFolderForSelectedNode,
  useSelectedFolder,
  useSetSelectedNode,
} from "@powerhousedao/reactor-browser";
import type { EditorProps } from "document-model";

export default function Editor({ children }: EditorProps) {
  const nodes = useNodesInSelectedDriveOrFolder();
  const folder = useSelectedFolder();
  const parent = useParentFolderForSelectedNode();
  const open = useSetSelectedNode();
  return (
    children ?? (
      <section>
        <h2>{folder?.name ?? "Project updates"}</h2>
        {folder && <button onClick={() => open(parent)}>Up</button>}
        {nodes
          .filter((node) =>
            isFileNodeKind(node)
              ? node.documentType === "project/project-update"
              : isFolderNodeKind(node),
          )
          .map((node) => (
            <button key={node.id} onClick={() => open(node)}>
              {node.name}
            </button>
          ))}
      </section>
    )
  );
}
