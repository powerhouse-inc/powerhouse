import type { EditorProps } from "document-model";

export default function Editor({ document }: EditorProps) {
  if (!document) return null;
  return <h2>{document.header.name}</h2>;
}
