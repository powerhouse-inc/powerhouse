import { writer } from "./writer.js";

export default {
  name: "review",
  appliesTo: "switchboard",
  contributions: {
    drives: [{ slug: "audit", name: "Audit" }],
  },
  hooks: {
    onReactorReady: () => writer.open(),
    onShutdown: () => writer.close(),
  },
};
