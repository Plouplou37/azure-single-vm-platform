// Form fields, after the sibling app's TextField / fieldRecipes: gradient border, label above,
// help or error text below. Additions: a required marker, and 16px text on phones (iOS zooms
// into any field whose text is smaller).
import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";

// The box: gradient border and background, from globals.css. Never add `form-input` to it.
export const FIELD_CLASS =
  "input-gradient-border w-full rounded-md px-3 py-2 text-base text-content outline-none placeholder:text-content-muted " +
  "disabled:cursor-not-allowed disabled:opacity-50 sm:py-1.5 sm:text-sm";

// A native <select>: its open list only inherits the background colour, which the gradient resets
export const SELECT_CLASS = `${FIELD_CLASS} [&>option]:bg-[var(--color-bg)] [&>option]:text-[var(--color-text)]`;

type Frame = { label: string; help?: ReactNode; error?: string; required?: boolean; className?: string };

function FieldFrame({ id, label, help, error, required, className = "", children }: Frame & { id: string; children: ReactNode }) {
  return (
    <div className={`flex min-w-0 flex-col gap-1 ${className}`}>
      <label htmlFor={id} className="text-xs font-medium text-content-secondary">
        {label}
        {required && (
          <span className="ml-0.5 text-theme-error" aria-hidden>
            *
          </span>
        )}
      </label>
      {children}
      {(error || help) && (
        <p id={`${id}-help`} className={`text-xs ${error ? "text-theme-error" : "text-content-muted"}`}>
          {error || help}
        </p>
      )}
    </div>
  );
}

// `required` is on by default: optional fields are the exception and say so
export function TextField({
  label,
  help,
  error,
  required = true,
  className,
  ...input
}: Frame & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <FieldFrame id={id} label={label} help={help} error={error} required={required} className={className}>
      <input
        id={id}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || help ? `${id}-help` : undefined}
        className={FIELD_CLASS}
        {...input}
      />
    </FieldFrame>
  );
}

export function TextArea({
  label,
  help,
  error,
  required = true,
  className,
  rows = 4,
  ...input
}: Frame & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  return (
    <FieldFrame id={id} label={label} help={help} error={error} required={required} className={className}>
      <textarea
        id={id}
        rows={rows}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || help ? `${id}-help` : undefined}
        className={`${FIELD_CLASS} resize-y`}
        {...input}
      />
    </FieldFrame>
  );
}

export function SelectField({
  label,
  help,
  error,
  required = true,
  className,
  children,
  ...select
}: Frame & SelectHTMLAttributes<HTMLSelectElement> & { children: ReactNode }) {
  const id = useId();
  return (
    <FieldFrame id={id} label={label} help={help} error={error} required={required} className={className}>
      <select
        id={id}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || help ? `${id}-help` : undefined}
        className={SELECT_CLASS}
        {...select}
      >
        {children}
      </select>
    </FieldFrame>
  );
}
