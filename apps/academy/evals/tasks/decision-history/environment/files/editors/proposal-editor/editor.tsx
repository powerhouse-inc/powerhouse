import type { ActionOf, DocumentOf, EditorProps } from "document-model";
import type { Proposal } from "../../document-models/proposal/index.js";

type Props = EditorProps<
  DocumentOf<typeof Proposal>,
  ActionOf<typeof Proposal>
>;

export default function Editor({ document }: Props) {
  return (
    <section>
      <h2>Proposal review</h2>
      <p>Score {document.state.global.score}</p>
    </section>
  );
}
