"use client";
// Dialogs, after the sibling app (Headless UI): title bar with a close button, content, footer with
// the actions on the right (Cancel first). Focus stays inside, Escape closes. On phones the panel
// rises from the bottom edge and uses the full width; its content scrolls if it is too tall.
import { DialogBackdrop, Dialog as HuiDialog, DialogPanel, DialogTitle } from "@headlessui/react";
import type { ReactNode } from "react";
import { IoAlertCircleOutline, IoCloseOutline } from "react-icons/io5";
import { Button } from "./Button";

type DialogProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  actions?: ReactNode;
  width?: "md" | "lg" | "xl";
};

const WIDTHS = { md: "sm:max-w-md", lg: "sm:max-w-lg", xl: "sm:max-w-2xl" };

export function Dialog({ open, onClose, title, children, actions, width = "md" }: DialogProps) {
  return (
    <HuiDialog open={open} onClose={onClose} className="relative z-50">
      <DialogBackdrop transition className="modal-backdrop fixed inset-0 transition-opacity duration-200 ease-out data-[closed]:opacity-0" />
      <div className="fixed inset-0 flex items-end justify-center sm:items-center sm:p-6">
        <DialogPanel
          transition
          className={`flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-xl border bg-surface shadow-xl transition duration-200 ease-out data-[closed]:translate-y-4 data-[closed]:opacity-0 sm:rounded-xl sm:data-[closed]:translate-y-0 sm:data-[closed]:scale-95 ${WIDTHS[width]}`}
        >
          <div className="flex items-center justify-between gap-3 border-b px-4 py-3 sm:px-5">
            <DialogTitle className="text-base font-semibold">{title}</DialogTitle>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer"
              className="-mr-1 rounded-md p-1.5 text-content-secondary transition-colors hover:bg-surface-hover hover:text-content"
            >
              <IoCloseOutline size={22} />
            </button>
          </div>
          <div className="overflow-y-auto px-4 py-4 sm:px-5">{children}</div>
          {actions && (
            <div className="flex flex-col-reverse gap-2 border-t bg-surface-bg px-4 py-3 sm:flex-row sm:justify-end sm:px-5">{actions}</div>
          )}
        </DialogPanel>
      </div>
    </HuiDialog>
  );
}

// Confirmation of an action that cannot be undone, or that cuts someone's access.
// While it runs, both buttons are locked and the dialog cannot be closed.
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  children,
  confirmLabel = "Confirmer",
  busy = false,
  danger = true,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  children: ReactNode;
  confirmLabel?: string;
  busy?: boolean;
  danger?: boolean;
}) {
  const close = () => {
    if (!busy) onClose();
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      title={title}
      actions={
        <>
          <Button variant="outlined" color={danger ? "danger" : "primary"} onClick={close} disabled={busy} fullWidth className="sm:w-auto">
            Annuler
          </Button>
          <Button color={danger ? "danger" : "primary"} onClick={onConfirm} busy={busy} fullWidth className="sm:w-auto">
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex items-start gap-3">
        {danger && (
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-theme-error-bg text-theme-error">
            <IoAlertCircleOutline size={22} aria-hidden />
          </span>
        )}
        <div className="text-sm leading-relaxed">{children}</div>
      </div>
    </Dialog>
  );
}
