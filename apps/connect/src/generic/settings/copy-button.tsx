import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";

/** Copies `value`; `label` names it, visibly when `showLabel`. */
export function CopyButton(props: {
  value: string;
  label: string;
  showLabel?: boolean;
}) {
  const { value, label, showLabel } = props;
  const [isCopied, setIsCopied] = useState(false);
  useEffect(() => {
    if (!isCopied) return;
    const id = setTimeout(() => setIsCopied(false), 1500);
    return () => clearTimeout(id);
  }, [isCopied]);
  const CopyIcon = isCopied ? Check : Copy;
  return (
    <button
      type="button"
      aria-label={showLabel ? undefined : label}
      onClick={() => {
        navigator.clipboard.writeText(value).then(
          () => setIsCopied(true),
          (error: unknown) => console.error("Could not copy:", error),
        );
      }}
      className={
        showLabel
          ? "inline-flex items-center gap-2 rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground transition-colors hover:hover-effect"
          : "inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground"
      }
    >
      <CopyIcon size={14} />
      {showLabel && (isCopied ? "Copied" : label)}
    </button>
  );
}
