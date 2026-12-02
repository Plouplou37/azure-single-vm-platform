// The small dark badge next to a name: Administrateur, Auditeur
export function RoleBadge({ children }: { children: string | null }) {
  if (!children) return null;
  return <span className="rounded bg-primary-dark px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-white">{children}</span>;
}
