import { createMockActionContext } from "@powerhousedao/pieces-framework";
import { expect, it } from "vitest";
import { billTime } from "./index.js";

it.each([
  [8009, 133],
  [8010, 134],
])(
  "rounds one minute at %i cents per hour",
  async (hourlyRateCents, amountCents) => {
    const description = "Advice";
    const context = createMockActionContext<typeof billTime.props>({
      propsValue: { description, minutes: 1, hourlyRateCents },
    });
    expect(await billTime.run(context)).toEqual({ description, amountCents });
  },
);
