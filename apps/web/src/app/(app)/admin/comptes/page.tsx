import { getMe } from "@/entities/user/server";
import { AccountsPanel } from "@/features/admin";

export default async function AdminAccountsPage() {
  const me = await getMe(); // the layout already checked it is an administrator or an auditor
  return <AccountsPanel meId={me?.id ?? 0} readOnly={!me?.isAdmin} />;
}
