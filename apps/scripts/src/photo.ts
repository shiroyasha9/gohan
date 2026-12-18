import { existsSync } from "node:fs";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { spawnSync, which } from "bun";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const SLOT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PIXEL_WIDTH = /pixelWidth: (\d+)/;
const PIXEL_HEIGHT = /pixelHeight: (\d+)/;
const LONG_SIDE = 768;
const QUALITY = 60;
// cwebp reads only these; anything else (HEIC, TIFF) goes through sips first.
const CWEBP_INPUTS = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const JPEG_INPUTS = new Set([".jpg", ".jpeg"]);
// Agent shells may lack Homebrew on PATH.
const CWEBP = which("cwebp") ?? "/opt/homebrew/bin/cwebp";

const EXIF_HEADER = "Exif\0\0";
const ORIENTATION_TAG = 0x01_12;
const SOS = 0xda;
const APP1 = 0xe1;

// EXIF orientation (1-8) of a JPEG, 1 when absent. Phones store photos
// sideways and set this tag; sips and cwebp both ignore it.
export function exifOrientation(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 4 || view.getUint16(0) !== 0xff_d8) {
    return 1;
  }
  let offset = 2;
  while (offset + 4 <= bytes.length && bytes[offset] === 0xff) {
    const marker = bytes[offset + 1];
    if (marker === SOS) {
      return 1;
    }
    const length = view.getUint16(offset + 2);
    const header = String.fromCharCode(...bytes.slice(offset + 4, offset + 10));
    if (marker === APP1 && header === EXIF_HEADER) {
      return orientationFromTiff(view, offset + 10, offset + 2 + length);
    }
    offset += 2 + length;
  }
  return 1;
}

function orientationFromTiff(view: DataView, tiff: number, end: number) {
  const fits = (at: number, size: number) =>
    at + size <= Math.min(end, view.byteLength);
  if (!fits(tiff, 8)) {
    return 1;
  }
  const le = view.getUint16(tiff) === 0x49_49;
  const ifd = tiff + view.getUint32(tiff + 4, le);
  if (!fits(ifd, 2)) {
    return 1;
  }
  const count = view.getUint16(ifd, le);
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12;
    if (!fits(entry, 12)) {
      return 1;
    }
    if (view.getUint16(entry, le) === ORIENTATION_TAG) {
      const value = view.getUint16(entry + 8, le);
      return value >= 1 && value <= 8 ? value : 1;
    }
  }
  return 1;
}

// sips edits that turn stored pixels into the upright image, in order.
// sips rotates clockwise.
export function orientationSteps(orientation: number): string[][] {
  const steps: Record<number, string[][]> = {
    2: [["-f", "horizontal"]],
    3: [["-r", "180"]],
    4: [["-f", "vertical"]],
    5: [
      ["-r", "90"],
      ["-f", "horizontal"],
    ],
    6: [["-r", "90"]],
    7: [
      ["-r", "270"],
      ["-f", "horizontal"],
    ],
    8: [["-r", "270"]],
  };
  return steps[orientation] ?? [];
}

function run(cmd: string[]): string {
  const result = spawnSync(cmd, { stderr: "pipe" });
  if (result.exitCode !== 0) {
    throw new Error(`${cmd[0]} failed: ${result.stderr.toString().trim()}`);
  }
  return result.stdout.toString();
}

// A JPEG copy of the input with its pixels upright, or the input itself when
// nothing needs changing. HEIC and TIFF come out of sips as JPEG with the
// orientation tag kept, so the same EXIF read covers them. PNG and WebP
// (screenshots, already upright) pass through as they are.
async function uprightSource(input: string, scratch: string): Promise<string> {
  const ext = extname(input).toLowerCase();
  let source = input;
  if (!CWEBP_INPUTS.has(ext)) {
    source = join(scratch, "converted.jpg");
    run(["sips", "-s", "format", "jpeg", input, "--out", source]);
  } else if (!JPEG_INPUTS.has(ext)) {
    return input;
  }
  const steps = orientationSteps(exifOrientation(await readFile(source)));
  if (steps.length === 0) {
    return source;
  }
  const upright = join(scratch, "upright.jpg");
  await copyFile(source, upright);
  for (const step of steps) {
    run(["sips", ...step, upright]);
  }
  return upright;
}

async function main() {
  const [input, date, slot] = process.argv.slice(2);
  if (!(input && date && slot && ISO_DATE.test(date) && SLOT.test(slot))) {
    console.error("Usage: photo.ts <input> <YYYY-MM-DD> <slot>");
    process.exit(1);
  }
  if (!existsSync(input)) {
    console.error(`No such file: ${input}`);
    process.exit(1);
  }

  const scratch = await mkdtemp(join(tmpdir(), "gohan-photo-"));
  try {
    const source = await uprightSource(input, scratch);
    const dims = run(["sips", "-g", "pixelWidth", "-g", "pixelHeight", source]);
    const width = Number(dims.match(PIXEL_WIDTH)?.[1]);
    const height = Number(dims.match(PIXEL_HEIGHT)?.[1]);
    if (!(width && height)) {
      throw new Error(`Could not read the size of ${input}`);
    }

    const [year, month] = date.split("-");
    const dir = join("data", "photos", year ?? "", month ?? "");
    await mkdir(dir, { recursive: true });
    const prefix = `${date}-${slot}-`;
    const taken = (await readdir(dir))
      .filter((f) => f.startsWith(prefix) && f.endsWith(".webp"))
      .map((f) => Number(f.slice(prefix.length, -".webp".length)))
      .filter(Number.isInteger);
    const n = Math.max(0, ...taken) + 1;
    const out = join(dir, `${prefix}${n}.webp`);

    let resize: string[] = [];
    if (Math.max(width, height) > LONG_SIDE) {
      resize =
        width >= height
          ? ["-resize", String(LONG_SIDE), "0"]
          : ["-resize", "0", String(LONG_SIDE)];
    }
    run([CWEBP, "-quiet", "-q", String(QUALITY), ...resize, source, "-o", out]);

    console.log(out);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  await main();
}
