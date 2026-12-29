import {
  EditorDocumentProvider,
  useDocumentById,
  useEditorModuleFor,
} from "@powerhousedao/reactor-browser";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/projects/$id")({
  component: Overview,
});

function BuildLabel() {
  const buildLabel = document.documentElement.dataset.buildLabel;
  return buildLabel ? <output aria-label="Build">{buildLabel}</output> : null;
}

function Overview() {
  const { id } = Route.useParams();
  const [document, dispatch] = useDocumentById(id);
  const editor = useEditorModuleFor(document);
  if (!document || !editor) return null;
  const Editor = editor.Component;
  return (
    <section>
      <h1>{document.header.name}</h1>
      <BuildLabel />
      <EditorDocumentProvider document={document} dispatch={dispatch}>
        <Editor document={document} dispatch={dispatch} />
      </EditorDocumentProvider>
    </section>
  );
}
