// Creates the Autumn Classics reading list through reactor-mcp, with the tool
// calls that "Work with documents through reactor-mcp" lists, as a coding
// agent does: the tools of the project's `mcp` script, which starts Vetra on
// the first call. run.ts puts the grader kit in /solution/grader-kit/.
// Usage: node /solution/seed.ts <drive name>, or `-` for no drive.
import { connectMcp } from "./grader-kit/vetra.ts";

const driveName = process.argv[2];
const documentType = "project/reading-list";
const mcp = await connectMcp();
try {
  await mcp.call("getDocumentModelSchema", {
    type: documentType,
    compact: true,
  });
  const { drives } = await mcp.call("getDrives");
  const driveId: string | undefined = drives.find(
    (drive: { name: string }) => drive.name === driveName,
  )?.id;
  if (driveName !== "-" && !driveId) {
    throw new Error(`No drive is named ${driveName}`);
  }
  const { documentId } = await mcp.call("createDocument", {
    documentType,
    name: "Autumn Classics",
    ...(driveId ? { driveId } : {}),
  });
  const result = await mcp.call("addActions", {
    documentId,
    actions: [
      ["middlemarch", "Middlemarch", "George Eliot"],
      ["things-fall-apart", "Things Fall Apart", "Chinua Achebe"],
      ["master-and-margarita", "The Master and Margarita", "Mikhail Bulgakov"],
    ].map(([id, title, author]) => ({
      type: "ADD_BOOK",
      input: { id, title, author },
    })),
  });
  if (!result.success) {
    throw new Error(`addActions failed: ${JSON.stringify(result)}`);
  }
} finally {
  mcp.close();
}
