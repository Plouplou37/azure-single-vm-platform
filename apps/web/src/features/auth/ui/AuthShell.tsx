"use client";
// Frame of the pages used before signing in (sign-in, activation, password), after the sibling app:
// a navy translucent panel over the landscape photo, the form card on one side and the management
// company's logo with the platform's purpose on the other. On phones: logo on top, card below,
// the photo and panel give way to the plain background so the form gets the whole width.
// The logo is /brand/logo.svg, light on the navy panel: each environment's own (deploy/brand,
// served by Caddy), otherwise the neutral one in public/brand.
import type { ReactNode } from "react";
import { useCompanyName } from "./CompanyName";

const POINTS = ["Conseils tracés de bout en bout", "Échanges et documents centralisés", "Décisions de gestion documentées"];

export function AuthShell({ title, children }: { title: string; children: ReactNode }) {
  const companyName = useCompanyName();
  return (
    <main className="flex min-h-[100dvh] items-start justify-center bg-surface-bg lg:items-center lg:bg-backdrop-1 lg:p-8">
      <div className="flex w-full flex-col lg:max-w-6xl lg:flex-row lg:items-center lg:gap-10 lg:rounded-3xl lg:bg-[rgb(42_72_105/0.85)] lg:p-10 lg:shadow-lg">
        {/* Brand: a band on phones, the right two thirds on large screens */}
        <div className="flex flex-col gap-3 bg-[rgb(42_72_105)] px-6 pb-8 pt-10 text-white lg:order-2 lg:flex-1 lg:bg-transparent lg:p-0">
          <span className="text-xs font-medium uppercase tracking-widest">Plateforme d'échanges entre CGP et gérants de fonds dédiés</span>
          <img src="/brand/logo.svg" alt={companyName} className="h-auto w-full max-w-[18rem] lg:max-w-lg" />
          <ul className="mt-4 hidden flex-col gap-2 text-sm text-white/85 lg:flex">
            {POINTS.map((point) => (
              <li key={point} className="flex items-center gap-3">
                <span className="hairline-gradient h-px w-6" aria-hidden />
                {point}
              </li>
            ))}
          </ul>
        </div>

        {/* The form card: overlaps the band on phones */}
        <section className="relative z-10 -mt-4 w-full px-4 pb-8 lg:order-1 lg:mt-0 lg:w-[26rem] lg:shrink-0 lg:p-0">
          <div className="flex flex-col gap-5 rounded-3xl border bg-surface p-6 shadow-xl sm:mx-auto sm:max-w-md sm:p-8">
            <h1 className="text-center text-2xl font-bold">{title}</h1>
            {children}
          </div>
        </section>
      </div>
    </main>
  );
}
