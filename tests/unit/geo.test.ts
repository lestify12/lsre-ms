import { describe, expect, it } from "vitest";
import { parseMapPin } from "@/lib/geo";

describe("map pins", () => {
  it("reads typed positions and Google Maps links", () => {
    expect(parseMapPin("25.0865, 55.1442")).toEqual({ lat: 25.0865, lng: 55.1442 });
    expect(parseMapPin("25.0865 55.1442")).toEqual({ lat: 25.0865, lng: 55.1442 });
    expect(parseMapPin("https://www.google.com/maps/place/Marina/@25.0805,55.1403,17z/data=x")).toEqual({ lat: 25.0805, lng: 55.1403 });
    expect(parseMapPin("https://maps.google.com/?q=25.2,55.27")).toEqual({ lat: 25.2, lng: 55.27 });
    expect(parseMapPin("https://www.google.com/maps/place/X/data=!3d25.1972!4d55.2744")).toEqual({ lat: 25.1972, lng: 55.2744 });
  });
  it("refuses text with no position", () => {
    expect(parseMapPin("https://maps.app.goo.gl/abc123")).toBeNull();
    expect(parseMapPin("Dubai Marina")).toBeNull();
    expect(parseMapPin("95.1, 55.2")).toBeNull();
  });
});
