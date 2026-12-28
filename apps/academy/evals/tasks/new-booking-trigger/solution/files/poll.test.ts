import { TriggerStrategy } from "@powerhousedao/pieces-framework";
import { afterEach, expect, it, vi } from "vitest";
import { pollingContext } from "../../testing/polling.js";
import { newBooking } from "./new-booking.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("skips the previous booking and delivers the new one", async () => {
  const first = { id: "west", sequence: 10, address: "1 High" };
  const second = { id: "east", sequence: 11, address: "2 High" };
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(Response.json([first]))
      .mockResolvedValueOnce(Response.json([first, second])),
  );
  if (newBooking.type !== TriggerStrategy.POLLING)
    throw new Error("Expected a polling trigger");
  const context = pollingContext("http://vendor.test/bookings");
  expect(await newBooking.run(context)).toEqual([first]);
  expect(await newBooking.run(context)).toEqual([second]);
});
