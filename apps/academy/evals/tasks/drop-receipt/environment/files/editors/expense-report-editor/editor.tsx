import type { ActionOf, DocumentOf, EditorProps } from "document-model";
import type { ExpenseReport } from "../../document-models/expense-report/index.js";

type Props = EditorProps<
  DocumentOf<typeof ExpenseReport>,
  ActionOf<typeof ExpenseReport>
>;

export default function Editor({ document }: Props) {
  return (
    <section>
      <h2>Expenses</h2>
      {document.state.global.expenses.map((expense) => (
        <div role="group" aria-label={expense.label} key={expense.id}>
          <h3>{expense.label}</h3>
          {expense.receipt?.fileName}
        </div>
      ))}
    </section>
  );
}
