import { existsSync, writeFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

export default {
  name: "load-depot",
  appliesTo: "switchboard",
  hooks: {
    async onDrivesReady() {
      const gate = process.env.DEPOT_GATE;
      if (!gate) return;
      writeFileSync(gate + ".pending", "");
      while (!existsSync(gate)) await delay(50);
    },
  },
};
