import { StatusPill } from "@/shared/ui";
import { STATUS, type PublicationStatus } from "../model/types";

export function PublicationStatusPill({ status }: { status: PublicationStatus }) {
  return <StatusPill tone={STATUS[status].tone}>{STATUS[status].label}</StatusPill>;
}
