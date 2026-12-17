import { useEffect, useState, type ReactNode } from "react";

/** How a light reads: lit green when something shipped or runs, else a status colour or a dim ring. */
export type Tone = "lit" | "busy" | "bad" | "off";

const toneClass: Record<Tone, string> = {
  lit: "bg-vetra-primary shadow-[0_0_8px_var(--color-vetra-primary)]",
  busy: "bg-warning motion-safe:animate-pulse",
  bad: "bg-destructive",
  off: "border border-muted-foreground/40",
};

/**
 * A status light. `label` is what it says to someone who can't see it, e.g.
 * "macOS: 2 installers"; `data-lit` says whether it is lit.
 */
export function Light({ tone, label }: { tone: Tone; label: string }) {
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      data-lit={String(tone === "lit")}
      className={`inline-block size-2.5 shrink-0 rounded-full ${toneClass[tone]}`}
    />
  );
}

const pillClass = {
  latest: "bg-vetra-primary/15 text-vetra-primary",
  removed: "bg-destructive/10 text-destructive",
  quiet: "bg-muted text-muted-foreground",
} as const;

/** A short marker beside a name: Latest, Removed, Used for updates. */
export function Pill({
  kind,
  children,
}: {
  kind: keyof typeof pillClass;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${pillClass[kind]}`}
    >
      {children}
    </span>
  );
}

const COPIED_FOR_MS = 1500;

/** Copies `text`; says Copied for a moment after. `label` names what it copies. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_FOR_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <button
      type="button"
      aria-label={label}
      onClick={() => {
        // Missing outside a secure context, whatever its type says.
        if (!("clipboard" in navigator)) return;
        void navigator.clipboard
          .writeText(text)
          .then(() => setCopied(true))
          .catch(() => setCopied(false));
      }}
      className="rounded-sm px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
    >
      <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
    </button>
  );
}
