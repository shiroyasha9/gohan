import { describe, expect, test } from "bun:test";
import { exifOrientation, orientationSteps } from "./photo.ts";

// SOI, an APP0 segment, then an APP1 Exif segment whose IFD0 holds a single
// Orientation entry, in the given TIFF byte order, then SOS.
function jpegWithOrientation(orientation: number, order: "II" | "MM") {
  const le = order === "II";
  const tiff = new DataView(new ArrayBuffer(26));
  tiff.setUint8(0, order.charCodeAt(0));
  tiff.setUint8(1, order.charCodeAt(1));
  tiff.setUint16(2, 42, le);
  tiff.setUint32(4, 8, le);
  tiff.setUint16(8, 1, le);
  tiff.setUint16(10, 0x01_12, le);
  tiff.setUint16(12, 3, le);
  tiff.setUint32(14, 1, le);
  tiff.setUint16(18, orientation, le);
  const exif = [
    ...new TextEncoder().encode("Exif\0\0"),
    ...new Uint8Array(tiff.buffer),
  ];
  return new Uint8Array([
    ...[0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0],
    ...[0xff, 0xe1, 0, exif.length + 2],
    ...exif,
    ...[0xff, 0xda, 0, 2],
  ]);
}

describe("exifOrientation", () => {
  test("reads the tag in both byte orders", () => {
    expect(exifOrientation(jpegWithOrientation(6, "MM"))).toBe(6);
    expect(exifOrientation(jpegWithOrientation(8, "II"))).toBe(8);
  });

  test("defaults to upright without a usable tag", () => {
    expect(
      exifOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]))
    ).toBe(1);
    expect(exifOrientation(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(1);
    expect(exifOrientation(jpegWithOrientation(9, "MM"))).toBe(1);
    expect(exifOrientation(jpegWithOrientation(6, "MM").slice(0, 30))).toBe(1);
  });
});

describe("orientationSteps", () => {
  test("maps each EXIF orientation to sips rotations and flips", () => {
    expect(orientationSteps(1)).toEqual([]);
    expect(orientationSteps(2)).toEqual([["-f", "horizontal"]]);
    expect(orientationSteps(3)).toEqual([["-r", "180"]]);
    expect(orientationSteps(4)).toEqual([["-f", "vertical"]]);
    expect(orientationSteps(5)).toEqual([
      ["-r", "90"],
      ["-f", "horizontal"],
    ]);
    expect(orientationSteps(6)).toEqual([["-r", "90"]]);
    expect(orientationSteps(7)).toEqual([
      ["-r", "270"],
      ["-f", "horizontal"],
    ]);
    expect(orientationSteps(8)).toEqual([["-r", "270"]]);
  });
});
