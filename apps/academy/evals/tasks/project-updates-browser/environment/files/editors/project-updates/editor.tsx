import {
  isFileNodeKind,
  useNodesInSelectedDrive,
  useSetSelectedNode,
} from "@powerhousedao/reactor-browser";
import type { EditorProps } from "document-model";

export default function Editor({ children }: EditorProps) {
  const nodes = useNodesInSelectedDrive() ?? [];
  const open = useSetSelectedNode();
  return (
    children ?? (
      <section>
        <h2>Project updates</h2>
        {nodes.filter(isFileNodeKind).map((file) => (
          <button
            key={file.id}
            onClick={() => open(nodes.find((n) => n.name === file.name))}
          >
            {file.name}
          </button>
        ))}
      </section>
    )
  );
}
