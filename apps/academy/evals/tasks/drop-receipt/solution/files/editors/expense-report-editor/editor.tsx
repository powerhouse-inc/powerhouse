import {
  useAttachmentPreview,
  useAttachments,
  useAttachmentUpload,
  useEditorFileDrop,
} from "@powerhousedao/reactor-browser";
import type {
  ActionOf,
  DocumentOf,
  EditorProps,
  GlobalStateOf,
} from "document-model";
import { useState } from "react";
import { ExpenseReport } from "../../document-models/expense-report/index.js";

type Props = EditorProps<
  DocumentOf<typeof ExpenseReport>,
  ActionOf<typeof ExpenseReport>
>;
type Expense = GlobalStateOf<typeof ExpenseReport>["expenses"][number];
type RowProps = Pick<Props, "dispatch"> & {
  documentId: string;
  expense: Expense;
};

function ExpenseRow({ documentId, expense, dispatch }: RowProps) {
  const { preprocess, upload } = useAttachmentUpload();
  const attachments = useAttachments();
  const [retry, setRetry] = useState<File>();
  const [status, setStatus] = useState("");
  const receipt = expense.receipt;
  const ready = !status || status === "Uploaded";
  const { url } = useAttachmentPreview({
    documentId,
    ref: ready ? receipt?.file : null,
  });

  async function attach(file: File) {
    setStatus("Uploading");
    setRetry(undefined);
    try {
      const prepared = await preprocess(file, { documentId });
      if (receipt?.file !== prepared.ref) {
        dispatch(
          ExpenseReport.actions.attachReceipt({
            expenseId: expense.id,
            file: prepared.ref,
            fileName: file.name,
            mimeType: file.type,
          }),
        );
      }
      await upload(prepared);
      setStatus("Uploaded");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Upload failed");
      setRetry(file);
    }
  }

  const { dragProps } = useEditorFileDrop({
    accept: [".png", ".jpg", ".jpeg"],
    onFiles: ([file]) => {
      if (file) void attach(file);
    },
  });
  return (
    <div role="group" aria-label={expense.label} {...dragProps}>
      <h3>{expense.label}</h3>
      <p role="status">{status}</p>
      {retry && <button onClick={() => void attach(retry)}>Retry</button>}
      {ready && receipt && (
        <>
          {url && <img src={url} alt={receipt.fileName} />}
          <button
            onClick={() =>
              void attachments?.saveAttachment(
                { documentId, ref: receipt.file },
                { fileName: receipt.fileName, mimeType: receipt.mimeType },
              )
            }
          >
            Download
          </button>
        </>
      )}
    </div>
  );
}

export default function Editor({ document, dispatch }: Props) {
  return (
    <section>
      <h2>Expenses</h2>
      {document.state.global.expenses.map((expense) => (
        <ExpenseRow
          key={expense.id}
          documentId={document.header.id}
          expense={expense}
          dispatch={dispatch}
        />
      ))}
    </section>
  );
}
