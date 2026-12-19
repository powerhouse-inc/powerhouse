import {
  loadDocumentsOfType,
  useDocumentLinkProps,
  useDocumentsOfType,
} from "@powerhousedao/reactor-browser";
import { createFileRoute } from "@tanstack/react-router";
import { ReadingList } from "document-models/reading-list";

export const Route = createFileRoute("/_app/reading-lists")({
  staticData: { nav: { label: "Reading Lists", order: 10 } },
  loader: () => loadDocumentsOfType(ReadingList, { limit: 20 }),
  component: ReadingLists,
});

function ReadingLists() {
  const { documents, hasNextPage, loadNextPage } = useDocumentsOfType(
    ReadingList,
    { limit: 20 },
  );
  return (
    <ul className="p-6">
      {documents.map((list) => (
        <ReadingListRow
          key={list.header.id}
          id={list.header.id}
          name={list.header.name}
        />
      ))}
      {hasNextPage && <button onClick={loadNextPage}>More</button>}
    </ul>
  );
}

function ReadingListRow({ id, name }: { id: string; name: string }) {
  // Undefined until a loaded drive lists the document.
  const link = useDocumentLinkProps(id);
  return <li>{link ? <a {...link}>{name}</a> : name}</li>;
}
