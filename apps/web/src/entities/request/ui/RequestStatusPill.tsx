import { StatusPill } from "@/shared/ui";
import { STATUS, type RequestStatus } from "../model/types";

export function RequestStatusPill({ status }: { status: RequestStatus }) {
  return <StatusPill tone={STATUS[status].tone}>{STATUS[status].label}</StatusPill>;
}
