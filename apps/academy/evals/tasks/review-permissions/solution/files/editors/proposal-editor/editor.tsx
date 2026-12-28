import { useCanExecute } from "@powerhousedao/reactor-browser";
import type { ActionOf, DocumentOf, EditorProps } from "document-model";
import { useState } from "react";
import { Proposal } from "../../document-models/proposal/index.js";

type Props = EditorProps<
  DocumentOf<typeof Proposal>,
  ActionOf<typeof Proposal>
>;

export default function Editor({ document, dispatch }: Props) {
  const { approved } = document.state.global;
  const [error, setError] = useState("");
  const { status, allAllowed, evaluations } = useCanExecute(
    document.header.id,
    [{ scope: "global", type: "APPROVE" }],
  );
  const verdict = evaluations?.[0];
  const canTry = status === "unsupported" || allAllowed === true;

  function approve() {
    setError("");
    dispatch(Proposal.actions.approve(), (errors) =>
      setError(errors[0]!.message),
    );
  }

  return (
    <section>
      <h2>Proposal review</h2>
      <p>{approved ? "Approved" : "Pending"}</p>
      {!approved && (
        <button disabled={!canTry} onClick={approve}>
          Approve
        </button>
      )}
      {verdict?.decision === "deny" && <p>{verdict.reason}</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
