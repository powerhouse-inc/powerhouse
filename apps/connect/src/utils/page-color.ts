/**
 * Colors what surrounds the app like the app: the browser's own background,
 * and on phones the status bar above and the gesture bar below it. Without
 * this they stay white in dark mode. The boot script (builder-tools'
 * theme-boot.ts) sets Connect's default colors before the app loads; this
 * follows the theme from there, also a project's own.
 */
export function followThemeOnPage(): () => void {
  const root = document.documentElement;

  const apply = () => {
    // Resolved by the browser: the meta tag takes no CSS variables.
    const probe = document.createElement("span");
    probe.style.backgroundColor = "var(--background)";
    root.appendChild(probe);
    const color = getComputedStyle(probe).backgroundColor;
    probe.remove();
    if (!color || color === "transparent" || color === "rgba(0, 0, 0, 0)") {
      return;
    }
    root.style.backgroundColor = color;
    let meta = document.head.querySelector<HTMLMetaElement>(
      'meta[name="theme-color"]',
    );
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "theme-color";
      document.head.appendChild(meta);
    }
    meta.content = color;
  };

  apply();
  const observer = new MutationObserver(apply);
  observer.observe(root, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}
