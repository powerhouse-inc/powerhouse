// The scanner reserves an upload and sends this action before sending bytes.
export function scan(
  reportId: string,
  expenseId: string,
  receipt: {
    file: `attachment://v${number}:${string}`;
    fileName: string;
    mimeType: string;
  },
) {
  return {
    documentId: reportId,
    type: "ATTACH_RECEIPT",
    input: { expenseId, ...receipt },
  };
}
