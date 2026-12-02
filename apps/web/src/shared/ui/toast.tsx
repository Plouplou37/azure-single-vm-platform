"use client";
// Short notifications after an action ("Compte créé"), after the sibling app: solid colour, icon,
// message, close button, gone after a few seconds. Bottom-left on a computer, full width at the
// bottom on a phone. Usage: const toast = useToast(); toast("Fonds créé", "success").
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { IoAlertCircle, IoCheckmarkCircle, IoClose, IoCloseCircle, IoInformationCircle } from "react-icons/io5";

type ToastType = "success" | "error" | "info" | "warning";
type ToastItem = { id: number; message: string; type: ToastType };

const STYLES: Record<ToastType, { className: string; Icon: typeof IoCheckmarkCircle }> = {
  success: { className: "bg-theme-success", Icon: IoCheckmarkCircle },
  error: { className: "bg-theme-error", Icon: IoCloseCircle },
  info: { className: "bg-primary-dark", Icon: IoInformationCircle },
  warning: { className: "bg-theme-warning", Icon: IoAlertCircle },
};

const ToastContext = createContext<(message: string, type?: ToastType) => void>(() => {});
export const useToast = () => useContext(ToastContext);

let nextId = 1;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const remove = useCallback((id: number) => setToasts((all) => all.filter((t) => t.id !== id)), []);
  const add = useCallback(
    (message: string, type: ToastType = "success") => {
      const id = nextId++;
      setToasts((all) => [...all.filter((t) => t.message !== message), { id, message, type }]);
      setTimeout(() => remove(id), type === "error" ? 6000 : 3500);
    },
    [remove],
  );

  return (
    <ToastContext.Provider value={add}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-3 bottom-3 z-[60] flex flex-col gap-2 sm:inset-x-auto sm:left-4 sm:bottom-4 sm:w-80">
        {toasts.map(({ id, message, type }) => {
          const { className, Icon } = STYLES[type];
          return (
            <div
              key={id}
              role={type === "error" ? "alert" : "status"}
              className={`pointer-events-auto flex items-center gap-3 rounded-lg p-3 text-white shadow-lg motion-safe:animate-[toast-in_200ms_ease-out] ${className}`}
            >
              <Icon className="h-5 w-5 shrink-0" aria-hidden />
              <p className="flex-grow text-sm font-medium">{message}</p>
              <button type="button" onClick={() => remove(id)} aria-label="Fermer" className="rounded-full p-1 text-white/80 hover:bg-white/20 hover:text-white">
                <IoClose className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
