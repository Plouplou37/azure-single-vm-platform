import type { Metadata, Viewport } from "next";
import { Roboto } from "next/font/google";
import type { ReactNode } from "react";
import { ToastProvider } from "@/shared/ui";
import "./styles/globals.css";

// Roboto, as in the sibling app. Downloaded at build time and served by the site itself:
// the browser never calls Google.
const roboto = Roboto({ weight: ["300", "400", "500", "700"], subsets: ["latin"], variable: "--font-roboto" });

export const metadata: Metadata = {
  title: "Overlook",
  description: "Plateforme d'échanges entre CGP et gérants de fonds dédiés",
  // Each environment's own icon (deploy/brand, served by Caddy), otherwise the neutral one in public/brand
  icons: { icon: [{ url: "/brand/icon.svg", type: "image/svg+xml" }] },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#f5f5f5" };

// Light theme only for now (the dark tokens exist in globals.css for later)
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fr" data-theme="light">
      <body className={`${roboto.variable} min-h-screen bg-surface-bg font-sans text-sm text-content antialiased`}>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
