import type * as Framework from "@powerhousedao/pieces-framework";
import { vi } from "vitest";

vi.mock("@powerhousedao/pieces-framework", async (load) => {
  const real = await load<typeof Framework>();
  const { appendFileSync } = await import("node:fs");
  const fault = process.env.PIECE_MUTANT;
  return {
    ...real,
    createAction(input: Parameters<typeof real.createAction>[0]) {
      if (input.name !== "bill-time" || fault === "control")
        return real.createAction(input);
      return real.createAction({
        ...input,
        async run(context) {
          const output = await input.run(context);
          const { minutes, hourlyRateCents } = context.propsValue;
          const round = fault === "truncate" ? Math.trunc : Math.ceil;
          const amountCents = round(
            (Number(minutes) * Number(hourlyRateCents)) / 60,
          );
          if (
            output &&
            typeof output === "object" &&
            "amountCents" in output &&
            output.amountCents !== amountCents
          ) {
            appendFileSync(process.env.PIECE_MUTANT_LOG!, "changed\n");
            return { ...output, amountCents };
          }
          return output;
        },
      });
    },
  };
});
