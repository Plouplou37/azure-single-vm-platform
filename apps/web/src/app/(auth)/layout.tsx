import type { ReactNode } from "react";
import { CompanyNameProvider } from "@/features/auth";

// Rendered at each request: COMPANY_NAME belongs to the environment, not to the build
export const dynamic = "force-dynamic";

// The pages before signing in: the name of the management company running this environment,
// for their frame (AuthShell)
export default function AuthLayout({ children }: { children: ReactNode }) {
  return <CompanyNameProvider name={process.env.COMPANY_NAME?.trim() || "Overlook"}>{children}</CompanyNameProvider>;
}
