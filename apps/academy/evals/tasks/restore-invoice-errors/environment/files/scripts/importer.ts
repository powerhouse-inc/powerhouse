export const invoiceErrors = {
  addLine: {
    id: "bca216a4-3b6a-562c-a702-7ab2df296719",
    code: "DUPLICATE_LINE",
  },
  removeLine: {
    id: "748dde79-b61e-5498-a032-c13e90d8ed00",
    code: "UNKNOWN_LINE",
  },
} as const;

export function canSkipDuplicate(error: { id: string; code: string }) {
  return (
    error.id === invoiceErrors.addLine.id &&
    error.code === invoiceErrors.addLine.code
  );
}
