import { Bot, Check } from "lucide-react";
import { useCopy } from "../hooks/use-copy.js";
import { cn } from "../lib/cn.js";
import { Button } from "../ui/button.js";

/** Copies a prompt that asks a coding agent to fix one problem. */
export function CopyPrompt({
  prompt,
  className,
}: {
  prompt: string;
  className?: string;
}) {
  const [copied, copy] = useCopy();
  return (
    <Button
      variant="outline"
      size="xs"
      data-testid="ph-copy-prompt"
      title="Copy a prompt that asks your agent to fix this"
      onClick={() => copy(prompt)}
      className={cn("font-normal", className)}
    >
      {copied ? <Check aria-hidden /> : <Bot aria-hidden />}
      {copied ? "Copied" : "Copy prompt"}
    </Button>
  );
}
