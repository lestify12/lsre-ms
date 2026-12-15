import type { MetadataRoute } from "next";

/** Lets agents install the app to their phone's home screen. Opens on the Today screen. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "LSRE Real Estate",
    short_name: "LSRE",
    description: "Leads, clients and deals for LSRE agents",
    id: "/",
    start_url: "/en/today",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#0f766e",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
