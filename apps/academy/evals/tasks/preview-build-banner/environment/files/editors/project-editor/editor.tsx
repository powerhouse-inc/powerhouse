import type { EditorProps } from "document-model";

export default function Editor({ document }: EditorProps) {
  if (!document) return null;
  return (
    <details>
      <summary>Project editor</summary>
      <p>Current project ID {document.header.id}</p>
    </details>
  );
}
