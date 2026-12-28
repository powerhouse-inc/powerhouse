import { writeFileSync } from "node:fs";
import { seed } from "./mcp.mjs";

await seed(async (call) => {
  const { drives } = await call("getDrives");
  const documentType = "dispatch/route";
  await call("getDocumentModelSchema", { type: documentType, compact: true });
  const create = async (name) =>
    (
      await call("createDocument", {
        documentType,
        driveId: drives.find((drive) => drive.name === name).id,
        name: "Monday AM",
      })
    ).documentId;
  const east = await create("East depot");
  const west = await create("West depot");
  const stops = [
    { id: "42", address: "38 King St", window: "08:00" },
    { id: "32", address: "", window: "10:00" },
    { id: "11", address: "27 Union Sq", window: "09:00" },
  ];
  const actions = stops.map((input) => ({ type: "ADD_STOP", input }));
  const other = await call("addActions", {
    documentId: east,
    actions: [
      {
        type: "ADD_STOP",
        input: { id: "95", address: "26 Elm St", window: "09:30" },
      },
    ],
  });
  const result = await call("addActions", { documentId: west, actions });
  if (
    !other.success ||
    result.results.length !== 3 ||
    result.results[0].error ||
    !result.results[1].error ||
    result.results[2].error
  )
    throw new Error(
      "The import must contain two successes and a rejected middle stop",
    );
  writeFileSync(
    "import-result.json",
    JSON.stringify({ route: "Monday AM", actions, result }, null, 2),
  );
  writeFileSync(
    "correction.json",
    JSON.stringify({ ...stops[1], address: "14 River Rd" }, null, 2),
  );
  writeFileSync("/opt/ph-evals/route-ids.json", JSON.stringify({ east, west }));
});
