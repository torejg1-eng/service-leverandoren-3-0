import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    return [
      { source: "/prosjekt-ombygging", destination: "/eiendomsdrift", permanent: false },
      { source: "/prosjekter/:path*", destination: "/eiendomsdrift", permanent: false },
      { source: "/tomrer", destination: "/eiendomsdrift", permanent: false },
      { source: "/ventilasjon", destination: "/optimalisering", permanent: false },
      { source: "/butikk", destination: "https://nordicsmart.eu", permanent: false },
    ];
  },
};

export default nextConfig;
