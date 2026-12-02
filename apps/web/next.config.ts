import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone", // a self-contained server.js: the Docker image needs no node_modules
  poweredByHeader: false,
  experimental: {
    // The rewrite below cuts request bodies at 10 MB by default: documents go up to 50 MB.
    // Dev only: on the VM, Caddy sends /api straight to the API.
    proxyClientMaxBodySize: "60mb",
  },

  // On a PC only: /api/* goes to the API started with npm run dev, so the browser sees a single
  // address (localhost:3000), as on the VM where Caddy does this job. Cookies then work the same way.
  // "Demandes" became "Conseils", the administration's lists the map: the links already sent
  // (e-mails, bookmarks) still lead somewhere
  async redirects() {
    return [
      { source: "/demandes", destination: "/conseils", permanent: true },
      { source: "/demandes/:path*", destination: "/conseils/:path*", permanent: true },
      // The administration's lists became sheets of the map of access (/admin)
      { source: "/admin/carte", destination: "/admin", permanent: false },
      { source: "/admin/organisations", destination: "/admin", permanent: false },
      { source: "/admin/fonds", destination: "/admin", permanent: false },
      { source: "/admin/fonds/gammes/:id", destination: "/admin?gamme=:id", permanent: false },
      { source: "/admin/fonds/:id", destination: "/admin?fonds=:id", permanent: false },
    ];
  },

  async rewrites() {
    if (process.env.NODE_ENV !== "development") return [];
    return [{ source: "/api/:path*", destination: `${process.env.API_URL ?? "http://localhost:4000"}/api/:path*` }];
  },
};

export default nextConfig;
