// @ts-check
import config from "../../powerhouse.config.json" with { type: "json" };

export default /** @satisfies {PHHost} */ ({
  name: "project-switchboard",
  runner: {
    module: "@powerhousedao/ph-cli/runners/switchboard",
    port: config.reactor?.port ?? 4001,
    plugins: ["./hosts/switchboard/plugins/load-depot.js"],
  },
  reactor: {
    protocol: config.connect?.reactor ?? {},
    drives: [{ slug: "depot", name: "Depot" }],
  },
});
