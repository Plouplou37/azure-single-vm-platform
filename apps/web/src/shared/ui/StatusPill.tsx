// A status shown as a small bordered pill: tinted background, border and text of the same colour,
// always with its label (never colour alone).
import type { ReactNode } from "react";

export type PillTone = "success" | "warning" | "error" | "info" | "neutral";

const TONES: Record<PillTone, string> = {
  // The success and warning colours are too pale for small text: mixed with the navy ink
  success: "border-theme-success-border bg-theme-success-bg text-[color:color-mix(in_srgb,var(--color-success)_70%,var(--color-text))]",
  warning: "border-theme-warning-border bg-theme-warning-bg text-[color:color-mix(in_srgb,var(--color-warning)_75%,var(--color-text))]",
  error: "border-theme-error-border bg-theme-error-bg text-theme-error",
  info: "border-bleu-atlantis/35 bg-bleu-atlantis/10 text-bleu-lapis",
  neutral: "border-border bg-surface-bg text-content-secondary",
};

export function StatusPill({ tone, children }: { tone: PillTone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-md border px-1.5 py-0.5 text-xs font-medium ${TONES[tone]}`}>
      {children}
    </span>
  );
}
