import type { ActionOf, DocumentOf, EditorProps } from "document-model";
import { Proposal } from "../../document-models/proposal/index.js";

type Props = EditorProps<
  DocumentOf<typeof Proposal>,
  ActionOf<typeof Proposal>
>;

export default function Editor({ document, dispatch }: Props) {
  const { approved } = document.state.global;
  return (
    <section>
      <h2>Proposal review</h2>
      <p>{approved ? "Approved" : "Pending"}</p>
      {!approved && (
        <button onClick={() => dispatch(Proposal.actions.approve())}>
          Approve
        </button>
      )}
    </section>
  );
}
