import { getConnectBaseViteConfig } from "@powerhousedao/builder-tools";
import { defineConfig, mergeConfig } from "vite";
import { buildInfo } from "./preview/build-info.js";

export default defineConfig(({ mode }) =>
  mergeConfig(
    getConnectBaseViteConfig({ mode, dirname: import.meta.dirname }),
    {
      plugins: [
        buildInfo(),
        {
          name: "preview-label",
          transformIndexHtml: {
            order: "pre",
            handler: () => [
              {
                tag: "script",
                attrs: { type: "module", src: "/preview/label.ts" },
                injectTo: "head",
              },
            ],
          },
        },
      ],
    },
  ),
);
