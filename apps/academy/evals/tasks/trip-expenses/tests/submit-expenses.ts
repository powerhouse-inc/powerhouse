// The finance client runs in Node. happy-dom would apply a browser preflight
// to the verifier's readiness checks and signed API calls.
import { createDocument, graphql, readDocument } from "./grader-kit/graphql.ts";
import { startSwitchboard } from "./grader-kit/switchboard.ts";

const type = "project/expense-report";
const actions = JSON.parse(process.argv[2]!);
const host = await startSwitchboard();
try {
  const url = host.graphqlUrl;
  const trip = await createDocument(url, {
    type,
    drive: "powerhouse",
    name: "Field trip",
    actions,
  });
  const other = await createDocument(url, {
    type,
    drive: "powerhouse",
    name: "Unsubmitted",
  });
  const { state } = await readDocument(url, trip.id);
  const query = (id: string) =>
    graphql(url, `query { expenseTotalCents(reportId: "${id}") }`);
  const empty = await query(other.id);
  const total = await query(trip.id);
  console.log(JSON.stringify({ id: trip.id, state, empty, total }));
} finally {
  await host.stop();
}
