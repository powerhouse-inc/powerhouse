import { writer } from "./writer.js";

export default {
  name: "review",
  appliesTo: "switchboard",
  hooks: {
    onReactorReady: () => writer.open(),
  },
};
