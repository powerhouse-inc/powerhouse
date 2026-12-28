export default {
  name: "review",
  runner: {
    module: "@powerhousedao/ph-cli/runners/connect",
    port: 3822,
    routes: "hosts/review/routes",
    outDir: ".ph/hosts/review/dist",
    plugins: [{ module: "@powerhousedao/connect/plugins/workflows" }],
  },
  config: {
    app: { basePath: "/review" },
    branding: { appName: "Grant review", favicon: "hosts/review/icon.svg" },
  },
};
