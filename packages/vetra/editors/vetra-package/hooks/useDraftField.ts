import { useEffect, useRef, useState } from "react";

export interface DraftField {
  /** What the field shows: the document's value, or what the person is typing. */
  text: string;
  /** The person's text is not valid (and is not written). */
  invalid: boolean;
  onChange: (next: string) => void;
  onFocus: () => void;
  onBlur: () => void;
}

/**
 * A form field that follows the document. It shows `value` unless the person
 * is editing it; `commit` is called only with text the person typed, once it
 * has rested for `delayMs` (or the field is left), passes `validate` and
 * differs from `value`, never with a value the field received. When the document changes with no edit
 * pending, or the field loses focus, the person's text gives way to the
 * document's, except text that is invalid: it stays, flagged, until corrected.
 * Empty text that does not validate is simply not written.
 */
export function useDraftField(
  value: string,
  commit: (next: string) => void,
  opts: { validate?: (next: string) => boolean; delayMs?: number } = {},
): DraftField {
  const delayMs = opts.delayMs ?? 300;
  const [draft, setDraft] = useState<string | null>(null);
  const commitRef = useRef(commit);
  commitRef.current = commit;
  const validateRef = useRef(opts.validate);
  validateRef.current = opts.validate;
  const valueRef = useRef(value);
  valueRef.current = value;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pending = () => timer.current !== undefined;

  const valid = (text: string) => validateRef.current?.(text) ?? true;
  const invalid = draft !== null && draft.trim() !== "" && !valid(draft);

  useEffect(() => () => clearTimeout(timer.current), []);

  // The document changed: a settled, valid draft gives way to it.
  useEffect(() => {
    setDraft((current) =>
      pending() ||
      (current !== null && current.trim() !== "" && !valid(current))
        ? current
        : null,
    );
  }, [value]);

  const settle = (next: string) => {
    if (valid(next) && next !== valueRef.current) commitRef.current(next);
  };

  return {
    text: draft ?? value,
    invalid,
    onChange: (next) => {
      setDraft(next);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        timer.current = undefined;
        settle(next);
      }, delayMs);
    },
    onFocus: () => undefined,
    onBlur: () => {
      // Leaving the field settles a pending edit at once.
      if (pending()) {
        clearTimeout(timer.current);
        timer.current = undefined;
        if (draft !== null) settle(draft);
      }
      setDraft((current) =>
        current !== null && current.trim() !== "" && !valid(current)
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
