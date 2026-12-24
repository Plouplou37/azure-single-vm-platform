import { ResetPassword } from "@/features/auth";

// /reinitialisation?token=… : the link from the "forgotten password" e-mail
export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return <ResetPassword token={token ?? ""} />;
}
