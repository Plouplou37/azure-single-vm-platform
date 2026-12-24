import { Activation } from "@/features/auth";

// /activation?token=… : the link from the activation e-mail
export default async function ActivationPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return <Activation token={token ?? ""} />;
}
