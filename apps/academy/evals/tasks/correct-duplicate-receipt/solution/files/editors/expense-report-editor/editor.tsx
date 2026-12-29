import type { ActionOf, DocumentOf, EditorProps } from "document-model";
import { useState } from "react";
import { ExpenseReport } from "../../document-models/expense-report/index.js";

type Props = EditorProps<
  DocumentOf<typeof ExpenseReport>,
  ActionOf<typeof ExpenseReport>
>;
const empty = { receipt: "", fare: "", date: "", note: "" };

export default function Editor({ document, dispatch }: Props) {
  const [draft, setDraft] = useState(empty);
  const [message, setMessage] = useState("");

  function add() {
    dispatch(
      ExpenseReport.actions.addExpense({ ...draft, fare: Number(draft.fare) }),
      (errors) => setMessage(errors[0]!.message),
      (_saved, { rejected }) => {
        if (rejected.length) return;
        setMessage("");
        setDraft(empty);
      },
    );
  }

  return (
    <section>
      <h2>Trip expenses</h2>
      <ul>
        {document.state.global.expenses.map((item) => (
          <li key={item.receipt}>
            {item.receipt} · {item.date} · {item.fare} · {item.note}
          </li>
        ))}
      </ul>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <label>
          Receipt number
          <input
            required
            value={draft.receipt}
            onChange={(e) => setDraft({ ...draft, receipt: e.target.value })}
          />
        </label>
        <label>
          Fare
          <input
            required
            inputMode="decimal"
            value={draft.fare}
            onChange={(e) => setDraft({ ...draft, fare: e.target.value })}
          />
        </label>
        <label>
          Date
          <input
            required
            type="date"
            value={draft.date}
            onChange={(e) => setDraft({ ...draft, date: e.target.value })}
          />
        </label>
        <label>
          Note
          <textarea
            value={draft.note}
            onChange={(e) => setDraft({ ...draft, note: e.target.value })}
          />
        </label>
        <button type="submit">Add</button>
        {message && <p role="alert">{message}</p>}
      </form>
    </section>
  );
}
