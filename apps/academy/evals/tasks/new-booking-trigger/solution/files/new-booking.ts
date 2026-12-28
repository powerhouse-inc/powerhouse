import {
  createTrigger,
  PieceAuth,
  TriggerStrategy,
} from "@powerhousedao/pieces-framework";
import { feedProps, readBookings } from "./vendor.js";

export const newBooking = createTrigger({
  name: "new-booking",
  displayName: "New booking",
  description: "Emit bookings after the last completed poll.",
  type: TriggerStrategy.POLLING,
  auth: PieceAuth.None(),
  props: feedProps,
  sampleData: { id: "J-3", sequence: 3, address: "11 Elm" },
  async onEnable() {},
  async onDisable() {},
  async run({ propsValue, store }) {
    const cursor = (await store.get<number>("sequence")) ?? 0;
    const page = await readBookings(propsValue.feedUrl);
    const fresh = page.filter((row) => row.sequence > cursor);
    const last = fresh.at(-1);
    if (last) await store.put("sequence", last.sequence);
    return fresh;
  },
});
