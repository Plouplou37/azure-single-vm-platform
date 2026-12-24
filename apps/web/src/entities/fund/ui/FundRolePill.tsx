import { StatusPill } from "@/shared/ui";
import { roleText, type MyFund } from "../model/types";

// The user's place on a fund: manager (blue), adviser, or the view of someone who does not follow it
export function FundRolePill({ fund }: { fund: Pick<MyFund, "side"> }) {
  return <StatusPill tone={fund.side === "manager" ? "info" : "neutral"}>{roleText(fund)}</StatusPill>;
}
