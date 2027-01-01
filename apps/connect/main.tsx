import { bootConnect, loadConnectApp } from "./src/boot.js";

// Paint the config-independent skeleton, start the runtime config fetch
// alongside it, and wait for the config. See src/boot.tsx for why the two
// overlap and what a failure renders.
const root = await bootConnect();
const components = await loadConnectApp(
  root,
  () => import("./src/components/app-loader.js"),
);
if (root && components) {
  root.render(<components.AppLoader />);
}
