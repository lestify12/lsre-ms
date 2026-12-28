"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";

export type MapMarker = { lat: number; lng: number; label: string; tone: "navy" | "green" | "red" | "amber" | "gray" };

const COLORS: Record<MapMarker["tone"], string> = { navy: "#0b1522", green: "#059669", red: "#e11d48", amber: "#d97706", gray: "#71717a" };
const DUBAI: [number, number] = [25.2048, 55.2708];

/**
 * A map (OpenStreetMap) with round markers and, optionally, the day's path. Leaflet is loaded in the browser only.
 */
export function LocationMap({ markers, path, height = 420 }: { markers: MapMarker[]; path?: [number, number][]; height?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const key = JSON.stringify([markers, path]);
  useEffect(() => {
    let map: import("leaflet").Map | null = null;
    let cancelled = false;
    void import("leaflet").then((L) => {
      if (cancelled || !box.current) return;
      map = L.map(box.current, { scrollWheelZoom: false }).setView(DUBAI, 11);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);
      const bounds: [number, number][] = [];
      if (path && path.length > 1) {
        L.polyline(path, { color: COLORS.navy, weight: 3, opacity: 0.5 }).addTo(map);
        bounds.push(...path);
      }
      for (const mk of markers) {
        L.circleMarker([mk.lat, mk.lng], { radius: 8, color: "#fff", weight: 2, fillColor: COLORS[mk.tone], fillOpacity: 1 })
          .bindTooltip(mk.label)
          .addTo(map);
        bounds.push([mk.lat, mk.lng]);
      }
      if (bounds.length === 1) map.setView(bounds[0], 15);
      else if (bounds.length > 1) map.fitBounds(bounds, { padding: [30, 30], maxZoom: 16 });
    });
    return () => {
      cancelled = true;
      map?.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- redrawn when the markers or path change (compared by value)
  }, [key]);
  return <div ref={box} style={{ height }} className="z-0 w-full overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100" />;
}
