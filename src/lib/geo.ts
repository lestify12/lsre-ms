/**
 * Reads a map pin typed or pasted by a person: "25.0865, 55.1442", or a Google Maps link
 * (".../@25.0865,55.1442,17z", "?q=25.0865,55.1442", "...!3d25.0865!4d55.1442"). Short links (maps.app.goo.gl) hold
 * no position and are not read. Null when there is no position in the text.
 */
export function parseMapPin(text: string): { lat: number; lng: number } | null {
  const t = decodeURIComponent(text.trim());
  const patterns = [/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/, /@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/, /[?&](?:q|query|ll|destination)=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/, /^(-?\d{1,2}\.\d+)\s*[, ]\s*(-?\d{1,3}\.\d+)$/];
  for (const p of patterns) {
    const m = t.match(p);
    if (!m) continue;
    const lat = Number(m[1]);
    const lng = Number(m[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
  }
  return null;
}

export const formatPin = (lat: number | null, lng: number | null) => (lat === null || lng === null ? "" : `${lat.toFixed(6)}, ${lng.toFixed(6)}`);
