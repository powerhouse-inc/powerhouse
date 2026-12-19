// Creates the Summer reading list with three books through reactor-mcp, as a
// coding agent does: the tools of the project's `mcp` script, which starts
// Vetra on the first call. Usage: node /solution/seed.ts <drive name>. It
// creates the drive when no drive has that name.
import { connectMcp } from "./grader-kit/vetra.ts";

const driveName = process.argv[2];
const mcp = await connectMcp();
try {
  const { drives } = await mcp.call("getDrives");
  const driveId: string =
    drives.find((d: { name: string }) => d.name === driveName)?.id ??
    // Both shapes, for versions that take only one of them.
    (
      await mcp.call("addDrive", {
        name: driveName,
        driveInput: { global: { name: driveName } },
      })
    ).driveId;
  const { documentId } = await mcp.call("createDocument", {
    documentType: "project/reading-list",
    driveId,
    name: "Summer",
  });
  await mcp.call("addActions", {
    documentId,
    actions: [
      ["dune", "Dune", "Frank Herbert"],
      ["emma", "Emma", "Jane Austen"],
      ["ulysses", "Ulysses", "James Joyce"],
    ].map(([id, title, author]) => ({
      type: "ADD_BOOK",
      input: { id, title, author },
    })),
  });
} finally {
  mcp.close();
}
