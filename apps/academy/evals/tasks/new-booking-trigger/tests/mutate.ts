import type * as Framework from "@powerhousedao/pieces-framework";
import { vi } from "vitest";

vi.mock("@powerhousedao/pieces-framework", async (load) => {
  const real = await load<typeof Framework>();
  const { appendFileSync } = await import("node:fs");
  return {
    ...real,
    createTrigger(input: Parameters<typeof real.createTrigger>[0]) {
      if (
        input.name !== "new-booking" ||
        process.env.PIECE_MUTANT === "control"
      )
        return real.createTrigger(input);
      return real.createTrigger({
        ...input,
        async run(context) {
          const store = {
            ...context.store,
            async get(key: string) {
              if ((await context.store.get(key)) != null)
                appendFileSync(process.env.PIECE_MUTANT_LOG!, "forgot\n");
              return null;
            },
          };
          return input.run({ ...context, store });
        },
      });
    },
  };
});
