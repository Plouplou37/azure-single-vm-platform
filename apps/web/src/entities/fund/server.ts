// Server components only (reads the visitor's cookie)
import { cache } from "react";
import { apiGet } from "@/shared/api/server";
import type { FundDetail } from "./model/types";

// One fund as the visitor may see it, or null (missing, or not theirs: the same answer).
// cache: the fund's layout and the tab it shows read it once per page.
export const getFund = cache((id: string) => apiGet<FundDetail>(`/funds/${encodeURIComponent(id)}`));
