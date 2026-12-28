import server from "../switchboard/host.js";

export default {
  name: "dev",
  runner: {
    module: "@powerhousedao/host-core/runners/compound",
    defaultVerb: "dev",
  },
  children: {
    "dev-switchboard": {
      host: "switchboard",
      runner: {
        plugins: [
          ...server.runner.plugins,
          { module: "@powerhousedao/vetra-studio/switchboard", verbs: ["dev"] },
        ],
      },
      config: { switchboard: { packages: { list: ["@powerhousedao/vetra"] } } },
      reactor: {
        ...server.reactor,
        drives: [
          ...server.reactor.drives,
          { slug: "vetra", name: "Vetra", projectHash: true },
        ],
      },
    },
  },
};
