import type { PropsWithChildren, ReactNode } from "react";

/**
 * Shown when startup cannot proceed. Deliberately built from plain elements:
 * this renders precisely when the runtime config is unavailable, so it must
 * not depend on anything that reads it.
 */
export function BootError({
  error,
  stage,
}: {
  error: unknown;
  stage: "configuration" | "application";
}): ReactNode {
  const message = error instanceof Error ? error.message : String(error);
  return (
    <div
      role="alert"
      className="flex h-screen flex-col items-center justify-center gap-3 bg-background p-6 text-center"
    >
      <h1 className="text-lg font-semibold text-foreground">
        Connect could not start
      </h1>
      <p className="max-w-prose text-sm text-foreground">
        {stage === "configuration"
          ? "Connect couldn’t load its runtime configuration."
          : "Connect couldn’t load the application files."}{" "}
        Reload the page to try again.
      </p>
      <pre className="max-w-prose overflow-x-auto rounded-sm bg-card px-3 py-2 text-left text-xs text-foreground">
        {message}
      </pre>
      <button
        type="button"
        className="rounded-sm bg-card px-4 py-2 text-sm font-medium text-foreground shadow-sm"
        onClick={() => {
          window.location.reload();
        }}
      >
        Reload
      </button>
    </div>
  );
}

// Keep the failure path free of lazy imports. A module request may have
// failed while Vite was replacing the very assets a complex fallback uses.
export function failedAppModule(error: unknown): {
  default: (props: PropsWithChildren) => ReactNode;
} {
  console.error("[connect:boot] the application failed to load:", error);
  return { default: () => <BootError stage="application" error={error} /> };
}
