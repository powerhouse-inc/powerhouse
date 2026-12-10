import { useEffect, useRef, useState } from "react";

export interface DraftField {
  /** What the field shows: the document's value, or what the person is typing. */
  text: string;
  /** The person's settled text is not valid (and is not written). */
  invalid: boolean;
  /** The field shows the person's text, not the document's. */
  dirty: boolean;
  onChange: (next: string) => void;
  onBlur: () => void;
}

/**
 * A form field that follows the document. It shows `value` unless the person
 * is editing it; `commit` is called only with text the person typed, once it
 * has rested for `delayMs` (or the field is left), passes `validate` and
 * differs from `value`, never with a value the field received.
 *
 * When the document changes with no edit pending, or the field is left, the
 * person's text gives way to the document's, with two exceptions: invalid text
 * stays, flagged once the edit rests, until corrected; and text just written
 * stays until the document shows it (writes land later in Connect). Empty text
 * that does not validate is simply not written.
 */
export function useDraftField(
  value: string,
  commit: (next: string) => void,
  opts: { validate?: (next: string) => boolean; delayMs?: number } = {},
): DraftField {
  const delayMs = opts.delayMs ?? 300;
  const [draft, setDraft] = useState<string | null>(null);
  // False while the person is typing: "invalid" is said only once the edit rests.
  const [settled, setSettled] = useState(true);
  const commitRef = useRef(commit);
  commitRef.current = commit;
  const validateRef = useRef(opts.validate);
  validateRef.current = opts.validate;
  const valueRef = useRef(value);
  valueRef.current = value;
  // The text last written, kept on screen until the document shows it.
  const committed = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pending = () => timer.current !== undefined;

  const valid = (text: string) => validateRef.current?.(text) ?? true;
  const invalidText = (text: string | null) =>
    text !== null && text.trim() !== "" && !valid(text);
  const invalid = settled && invalidText(draft);

  useEffect(() => () => clearTimeout(timer.current), []);

  // The document changed: a settled, valid draft gives way to it.
  useEffect(() => {
    setDraft((current) => (pending() || invalidText(current) ? current : null));
  }, [value]);

  const settle = (next: string) => {
    if (valid(next) && next !== valueRef.current) {
      committed.current = next;
      commitRef.current(next);
    }
  };

  return {
    text: draft ?? value,
    invalid,
    dirty: draft !== null,
    onChange: (next) => {
      setDraft(next);
      setSettled(false);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        timer.current = undefined;
        settle(next);
        setSettled(true);
      }, delayMs);
    },
    onBlur: () => {
      // Leaving the field settles a pending edit at once.
      if (pending()) {
        clearTimeout(timer.current);
        timer.current = undefined;
        if (draft !== null) settle(draft);
      }
      setSettled(true);
      setDraft((current) =>
        invalidText(current) ||
        (current !== null &&
          current === committed.current &&
          current !== valueRef.current)
          ? current
          : null,
      );
    },
  };
}

/** A web address: http or https, parseable. */
export function isWebUrl(text: string): boolean {
  if (!URL.canParse(text)) return false;
  const { protocol } = new URL(text);
  return protocol === "http:" || protocol === "https:";
}
