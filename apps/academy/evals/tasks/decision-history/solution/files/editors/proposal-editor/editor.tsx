import { useDocumentOperations } from "@powerhousedao/reactor-browser";
import type { ActionOf, DocumentOf, EditorProps } from "document-model";
import type { Proposal } from "../../document-models/proposal/index.js";

type Props = EditorProps<
  DocumentOf<typeof Proposal>,
  ActionOf<typeof Proposal>
>;

export default function Editor({ document }: Props) {
  const { operations, fetchNextPage, hasNextPage, isLoading } =
    useDocumentOperations(document.header.id, "global", { limit: 2 });

  return (
    <section>
      <h2>Proposal review</h2>
      <p>Score {document.state.global.score}</p>
      <h3>{document.header.revision.global} changes</h3>
      <ol>
        {operations.map((operation) => {
          const { score, note } = operation.action.input as {
            score: number;
            note: string;
          };
          return (
            <li key={operation.index}>
              <span>Score {score}</span> · {note} {operation.error}
            </li>
          );
        })}
      </ol>
      {hasNextPage && (
        <button disabled={isLoading} onClick={fetchNextPage}>
          Load more
        </button>
      )}
    </section>
  );
}
