import {
  EditorDocumentProvider,
  useDocumentById,
  useEditorModuleFor,
} from "@powerhousedao/reactor-browser";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/milestones/$id")({
  component: MilestonePage,
});

function MilestonePage() {
  const { id } = Route.useParams();
  const [document, dispatch] = useDocumentById(id);
  const editor = useEditorModuleFor(document);
  if (!document || !editor) return null;
  const Editor = editor.Component;
  return (
    <section>
      <h1>{document.header.name}</h1>
      <EditorDocumentProvider document={document} dispatch={dispatch}>
        <Editor document={document} dispatch={dispatch} />
      </EditorDocumentProvider>
    </section>
  );
}
