import { getMe } from "@/entities/user/server";
import { FeedbackPanel } from "@/features/admin";

export default async function AdminFeedbackPage() {
  const me = await getMe(); // the layout already checked it is an administrator or an auditor
  return <FeedbackPanel readOnly={!me?.isAdmin} />;
}
