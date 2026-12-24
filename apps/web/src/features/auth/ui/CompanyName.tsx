"use client";
// The name of the management company running this environment (COMPANY_NAME): read by the (auth)
// layout at each request, never at build time (one image serves every environment), and given
// here to the frame of the pages before signing in, whatever page renders it.
import { createContext, useContext, type ReactNode } from "react";

const CompanyName = createContext("Overlook");

export function CompanyNameProvider({ name, children }: { name: string; children: ReactNode }) {
  return <CompanyName.Provider value={name}>{children}</CompanyName.Provider>;
}

export const useCompanyName = () => useContext(CompanyName);
