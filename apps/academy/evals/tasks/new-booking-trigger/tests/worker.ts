import { loadPieceFromDir } from "@powerhousedao/reactor-workflow/testing";
import { writeFileSync } from "node:fs";
import { pollingContext } from "../testing/polling.ts";

const [, , dir, feed, store, result, count] = process.argv;
const { piece } = await loadPieceFromDir(dir!);
const trigger = piece.getTrigger?.("new-booking");
if (!trigger?.run)
  throw new Error("The installed piece has no new-booking trigger");
const context = pollingContext(feed!, store!);
const deliveries = [];
for (let i = 0; i < Number(count); i++)
  deliveries.push(await trigger.run(context));
writeFileSync(result!, JSON.stringify(deliveries));
