import type { ActionOf, DocumentOf, EditorProps } from "document-model";
import { ExpenseReport } from "../../document-models/expense-report/index.js";

type Props = EditorProps<
  DocumentOf<typeof ExpenseReport>,
  ActionOf<typeof ExpenseReport>
>;

export default function Editor({ document, dispatch }: Props) {
  const { expenses, totalCents } = document.state.global;
  return (
    <section>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          const description = String(values.get("description"));
          const amountCents = Math.round(Number(values.get("amount")) * 100);
          if (description.trim() && amountCents > 0) {
            dispatch(
              ExpenseReport.actions.addExpense({ description, amountCents }),
            );
            event.currentTarget.reset();
          }
        }}
      >
        <label>
          Description
          <input name="description" required />
        </label>
        <label>
          Amount (USD)
          <input name="amount" required type="number" min="0.01" step="0.01" />
        </label>
        <button type="submit">Add expense</button>
      </form>
      <ul>
        {expenses.map((entry, i) => (
          <li key={i}>
            {entry.description} ${(entry.amountCents / 100).toFixed(2)}
          </li>
        ))}
      </ul>
      <p>Trip total: ${(totalCents / 100).toFixed(2)}</p>
    </section>
  );
}
