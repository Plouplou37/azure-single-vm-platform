// Server components only (reads the visitor's cookie)
import { apiGet } from "@/shared/api/server";
import type { User } from "./model/types";

// The signed-in visitor, or null
export const getMe = () => apiGet<User>("/me");
