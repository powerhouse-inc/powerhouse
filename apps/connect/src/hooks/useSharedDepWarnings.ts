import type { PackageDeps } from "@powerhousedao/shared/connect";
import type { RegistryPackage } from "@powerhousedao/shared/registry";
import { toCdnUrl } from "@powerhousedao/shared/registry/urls";
import { useCallback, useEffect, useRef, useState } from "react";
import { sharedDepMismatchWarnings } from "../package-manager.js";
import { getSharedDeps } from "../shared-deps.js";

type Row = Pick<RegistryPackage, "name" | "version">;

const specOf = ({ name, version }: Row) =>
  version ? `${name}@${version}` : name;

/**
 * Looks up a row's shared-dependency warnings: the ranges its version declares
 * that this Connect's own versions do not satisfy.
 *
 * Kept per version and only for this session. A saved warning would outlive
 * both the package version and the Connect it was about.
 */
export function useSharedDepWarnings(
  rows: Row[],
  registryUrl: string | null,
): (row: Row) => string[] | undefined {
  const [warnings, setWarnings] = useState<Record<string, string[]>>({});

  // Null in dev and vendor-off builds: nothing to compare against.
  const [hostVersions, setHostVersions] = useState<Record<
    string,
    string
  > | null>(null);
  useEffect(() => {
    let cancelled = false;
    void getSharedDeps().then((deps) => {
      if (!cancelled) setHostVersions(deps?.versions ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // One request at a time: a first load has a row for every package. Without
  // an answer there is no warning.
  const attemptedRef = useRef(new Set<string>());
  useEffect(() => {
    if (!registryUrl || !hostVersions) return;
    const cdnUrl = toCdnUrl(registryUrl);
    const pending = rows.filter(
      (row) => !attemptedRef.current.has(specOf(row)),
    );
    let cancelled = false;
    void (async () => {
      for (const row of pending) {
        if (cancelled) return;
        const spec = specOf(row);
        if (attemptedRef.current.has(spec)) continue;
        attemptedRef.current.add(spec);
        try {
          const version = row.version ? `@${row.version}` : "";
          const res = await fetch(
            `${cdnUrl}/${encodeURIComponent(row.name)}${version}/package.json`,
          );
          if (!res.ok) continue;
          const found = sharedDepMismatchWarnings(
            (await res.json()) as PackageDeps,
            hostVersions,
          );
          if (found.length > 0)
            setWarnings((old) => ({ ...old, [spec]: found }));
        } catch {
          // no warning
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [registryUrl, hostVersions, rows]);

  return useCallback((row) => warnings[specOf(row)], [warnings]);
}
