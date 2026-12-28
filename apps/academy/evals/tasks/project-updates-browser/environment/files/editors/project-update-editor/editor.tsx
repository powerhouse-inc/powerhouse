import {
  useParentFolderForSelectedNode,
  useSetSelectedNode,
} from "@powerhousedao/reactor-browser";
import type { ActionOf, DocumentOf, EditorProps } from "document-model";
import type { ProjectUpdate } from "../../document-models/project-update/index.js";

type Props = EditorProps<
  DocumentOf<typeof ProjectUpdate>,
  ActionOf<typeof ProjectUpdate>
>;

export default function Editor({ document }: Props) {
  const folder = useParentFolderForSelectedNode();
  const open = useSetSelectedNode();
  return (
    <article>
      <h2>{document.header.name}</h2>
      <p>Report ID {document.header.id}</p>
      <button onClick={() => open(folder)}>Back to folder</button>
    </article>
  );
}
