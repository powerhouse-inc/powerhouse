import type { Plugin } from "vite";

const VIEWPORT =
  /(<meta\s[^>]*name=["']viewport["'][^>]*content=["'])([^"']*)/i;

/**
 * Lets a built Connect app draw behind a phone's gesture bar, which is white
 * in dark mode otherwise. Connect's layout keeps clear of the bar. Done here
 * and not in the project template, so existing projects get it as well; a
 * page that names its own `viewport-fit` keeps it.
 */
export function connectViewportFitPlugin(): Plugin {
  return {
    name: "ph-connect-viewport-fit",
    transformIndexHtml(html) {
      return html.replace(VIEWPORT, (tag, start: string, content: string) =>
        content.includes("viewport-fit")
          ? tag
          : `${start}${content.trim()}, viewport-fit=cover`,
      );
    },
  };
}
