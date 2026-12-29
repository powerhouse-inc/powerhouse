import type { ReactNode } from "react";

export const inputClass =
  "w-full rounded-md border border-border px-3 py-2 text-foreground placeholder:text-muted-foreground focus:border-transparent focus:ring-2 focus:ring-ring focus:outline-none disabled:disabled-effect";

export const buttonClass =
  "rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:disabled-effect";

/** A titled block of the editor. */
export function Section({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-3 rounded-md border border-border bg-background p-4">
      <h2 className="text-base font-semibold text-foreground">{title}</h2>
      {children}
    </section>
  );
}

/** A label above one control. */
export function Field({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label
        htmlFor={id}
        className="mb-2 block text-sm font-medium text-foreground"
      >
        {label}
      </label>
      {children}
    </div>
  );
}

/** Why the last input is not accepted, in the editor's warning colour. */
export function Problem({ text }: { text: string | null }) {
  return text ? <p className="text-sm text-warning">{text}</p> : null;
}
