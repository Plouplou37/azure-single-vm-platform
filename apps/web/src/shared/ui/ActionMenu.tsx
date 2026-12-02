"use client";
// The « ⋯ » of a sheet: its less frequent actions (delete…), in a small menu. The same items can
// open at the pointer (ContextMenu: a right click on the map).
import { Menu, MenuButton, MenuItem, MenuItems } from "@headlessui/react";
import { useEffect, useRef } from "react";
import { IoEllipsisHorizontal } from "react-icons/io5";

export type MenuAction = {
  label: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  hint?: string; // why it is disabled, on a second line
};

const PANEL =
  "z-50 min-w-52 max-w-72 overflow-hidden rounded-xl border bg-surface py-1 shadow-lg focus:outline-none";

function itemClass(a: MenuAction) {
  return `flex w-full flex-col items-start border-l-2 border-transparent px-4 py-2 text-left text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
    a.danger ? "text-theme-error enabled:hover:border-theme-error data-[focus]:border-theme-error" : "enabled:hover:border-bleu-atlantis enabled:hover:text-bleu-atlantis data-[focus]:border-bleu-atlantis"
  }`;
}

function Label({ action }: { action: MenuAction }) {
  return (
    <>
      <span>{action.label}</span>
      {action.disabled && action.hint && <span className="text-xs text-content-muted">{action.hint}</span>}
    </>
  );
}

export function ActionMenu({ label, actions }: { label: string; actions: MenuAction[] }) {
  return (
    <Menu as="div" className="relative shrink-0">
      <MenuButton
        aria-label={label}
        title={label}
        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-content-muted transition-colors hover:bg-surface-hover hover:text-content data-[open]:bg-surface-hover"
      >
        <IoEllipsisHorizontal className="h-4 w-4" aria-hidden />
      </MenuButton>
      <MenuItems
        anchor="bottom end"
        transition
        className={`${PANEL} [--anchor-gap:0.25rem] transition duration-150 ease-out data-[closed]:scale-95 data-[closed]:opacity-0`}
      >
        {actions.map((a) => (
          <MenuItem key={a.label} disabled={a.disabled}>
            <button type="button" onClick={a.onClick} disabled={a.disabled} className={itemClass(a)}>
              <Label action={a} />
            </button>
          </MenuItem>
        ))}
      </MenuItems>
    </Menu>
  );
}

// The same items at the pointer; closes on a click elsewhere, Échap, or a scroll
export function ContextMenu({ at, actions, onClose }: { at: { x: number; y: number }; actions: MenuAction[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const escape = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    window.addEventListener("wheel", onClose, { passive: true });
    ref.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("wheel", onClose);
    };
  }, [onClose]);
  // Kept inside the window
  const x = Math.min(at.x, window.innerWidth - 300);
  const y = Math.min(at.y, window.innerHeight - 60 * actions.length - 16);
  return (
    <div ref={ref} role="menu" className={`${PANEL} fixed`} style={{ left: x, top: y }}>
      {actions.map((a) => (
        <button
          key={a.label}
          type="button"
          role="menuitem"
          disabled={a.disabled}
          onClick={() => {
            onClose();
            a.onClick();
          }}
          className={itemClass(a)}
        >
          <Label action={a} />
        </button>
      ))}
    </div>
  );
}
