export default {
  name: "apply",
  runner: {
    module: "@powerhousedao/ph-cli/runners/connect",
    port: 3821,
    routes: "hosts/apply/routes",
    outDir: ".ph/hosts/apply/dist",
    plugins: [],
  },
  config: {
    app: { basePath: "/apply" },
    branding: {
      appName: "Grant applications",
      favicon: "hosts/apply/icon.svg",
    },
  },
};
