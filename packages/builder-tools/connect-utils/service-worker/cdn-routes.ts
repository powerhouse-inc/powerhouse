/**
 * The package files the service worker caches from the registry CDN,
 * `<registry>/-/cdn/<name>@<version>/<file>`: which are entry points, and
 * whether a path names one exact version or a tag (`latest`, `next`, or no
 * version at all) that moves on to each new build.
 */
const CDN = "/-/cdn/";
const EXACT_VERSION =
  /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

/** An entry point Connect imports by the package's address (not a content-hashed chunk). */
export function isPackageEntry(pathname: string): boolean {
  return (
    pathname.includes(CDN) &&
    (pathname.endsWith("/browser/index.js") ||
      pathname.endsWith("/style.css") ||
      pathname.endsWith("/package.json"))
  );
}

/** The version a CDN path names after its package name, or undefined for none. */
function versionOf(pathname: string): string | undefined {
  const at = pathname.indexOf(CDN);
  if (at < 0) return undefined;
  const [first = "", second = ""] = pathname.slice(at + CDN.length).split("/");
  const nameAndVersion = first.startsWith("@") ? `${first}/${second}` : first;
  const separator = nameAndVersion.lastIndexOf("@");
  return separator > 0 ? nameAndVersion.slice(separator + 1) : undefined;
}

/** Whether a CDN path names one exact version, whose files never change. */
export function isPinnedPackagePath(pathname: string): boolean {
  const version = versionOf(pathname);
  return version !== undefined && EXACT_VERSION.test(version);
}
