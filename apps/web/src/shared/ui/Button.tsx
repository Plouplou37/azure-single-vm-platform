// Buttons, after the sibling app's kit: contained (navy), outlined, ghost; primary / danger / success.
// A busy button shows a spinner and cannot be clicked twice.
import { forwardRef, type AnchorHTMLAttributes, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Spinner } from "./Spinner";

type Variant = "contained" | "outlined" | "ghost";
type Color = "primary" | "danger" | "success";
type Size = "sm" | "md";

const COLORS: Record<Color, Record<Variant, string>> = {
  primary: {
    contained: "bg-primary-dark text-white hover:bg-primary-dark/85 disabled:bg-primary-dark/50",
    outlined: "border border-primary/30 bg-surface text-content hover:border-bleu-atlantis/80 hover:text-bleu-atlantis disabled:opacity-50",
    ghost: "text-content hover:bg-primary/5 disabled:text-content/40",
  },
  danger: {
    contained: "bg-theme-error text-white hover:bg-theme-error/85 disabled:bg-theme-error/50",
    outlined: "border border-theme-error-border text-theme-error hover:bg-theme-error-bg disabled:opacity-50",
    ghost: "text-theme-error hover:bg-theme-error-bg disabled:opacity-50",
  },
  success: {
    contained: "bg-theme-success text-white hover:bg-theme-success/85 disabled:bg-theme-success/50",
    outlined: "border border-theme-success-border text-theme-success hover:bg-theme-success-bg disabled:opacity-50",
    ghost: "text-theme-success hover:bg-theme-success-bg disabled:opacity-50",
  },
};

// md is 40px high on phones (an easy target for a finger), 34px from sm up
const SIZES: Record<Size, string> = {
  sm: "min-h-8 px-2.5 py-1 text-xs gap-1",
  md: "min-h-10 px-4 py-2 text-sm gap-1.5 sm:min-h-[34px] sm:py-1.5",
};

type Style = { variant?: Variant; color?: Color; size?: Size; fullWidth?: boolean; icon?: ReactNode };

export const buttonClass = ({ variant = "contained", color = "primary", size = "md", fullWidth }: Style = {}) =>
  `inline-flex items-center justify-center rounded-md font-medium transition-colors duration-150 focus:outline-none ` +
  `focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-not-allowed ${SIZES[size]} ${COLORS[color][variant]} ` +
  (fullWidth ? "w-full" : "");

type ButtonProps = Style & ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean };

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant, color, size, fullWidth, icon, busy, className = "", children, disabled, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={`${buttonClass({ variant, color, size, fullWidth })} ${className}`}
      {...rest}
    >
      {busy ? <Spinner className="h-4 w-4" /> : icon && <span className="shrink-0">{icon}</span>}
      {children}
    </button>
  );
});

// A link that looks like a button (navigation, downloads)
export function ButtonLink({
  variant,
  color,
  size,
  fullWidth,
  icon,
  className = "",
  children,
  ...rest
}: Style & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a className={`${buttonClass({ variant, color, size, fullWidth })} ${className}`} {...rest}>
      {icon && <span className="shrink-0">{icon}</span>}
      {children}
    </a>
  );
}

// A square icon-only button; the label is read by screen readers and shown on hover
export function IconButton({
  label,
  children,
  className = "",
  ...rest
}: { label: string; children: ReactNode } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`inline-flex h-10 w-10 items-center justify-center rounded-md text-content-secondary transition-colors hover:bg-surface-hover hover:text-content focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
