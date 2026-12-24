import { redirect } from "next/navigation";
import { getMe } from "@/entities/user/server";
import { AccountPage } from "@/views/account";

export default async function Account() {
  const me = await getMe();
  if (!me) redirect("/connexion");
  return <AccountPage user={me} />;
}
