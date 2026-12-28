import { useSelectedDocumentSafe } from "@powerhousedao/reactor-browser";
import { useState } from "react";
import { Milestone } from "../../document-models/milestone/index.js";

export default function Editor() {
  const [document, dispatch] = useSelectedDocumentSafe();
  const [draft, setDraft] = useState<string>();
  if (!document || !Milestone.utils.isDocumentOfType(document))
    return <p>Select a milestone</p>;
  const dueDate = draft ?? document.state.global.dueDate;
  return (
    <section>
      <label>
        Due date
        <input
          type="date"
          value={dueDate}
          onChange={(e) => setDraft(e.target.value)}
        />
      </label>
      <button
        onClick={() => dispatch(Milestone.actions.setDueDate({ dueDate }))}
      >
        Save date
      </button>
    </section>
  );
}
