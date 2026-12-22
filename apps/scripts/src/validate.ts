import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import {
  dayFileSchema,
  dietChartSchema,
  dishesFileSchema,
  foodsFileSchema,
  labsFileSchema,
  measuresFileSchema,
  profileSchema,
  targetsSchema,
} from "@gohan/core";
import { Glob } from "bun";

interface Validator {
  safeParse: (raw: unknown) =>
    | { success: true }
    | {
        success: false;
        error: { issues: Array<{ path: PropertyKey[]; message: string }> };
      };
}

function schemaFor(path: string): Validator | null {
  if (path.includes("data/days/")) {
    return dayFileSchema;
  }
  if (path.includes("data/diet-chart/")) {
    return dietChartSchema;
  }
  if (path.includes("data/targets/")) {
    return targetsSchema;
  }
  if (path.includes("data/labs/")) {
    return labsFileSchema;
  }
  const name = basename(path);
  if (name === "foods.json") {
    return foodsFileSchema;
  }
  if (name === "measures.json") {
    return measuresFileSchema;
  }
  if (name === "dishes.json") {
    return dishesFileSchema;
  }
  if (name === "profile.json") {
    return profileSchema;
  }
  return null;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

// Dated files are found by name, so the name must match the date inside.
function fileNameIssue(path: string, raw: unknown): string | null {
  const name = basename(path, ".json");
  if (!ISO_DATE.test(name)) {
    return null;
  }
  const key =
    path.includes("data/diet-chart/") || path.includes("data/targets/")
      ? "effectiveFrom"
      : "date";
  const value = (raw as Record<string, unknown>)[key];
  return value === name
    ? null
    : `${path}:\n  ${key}: ${String(value)} does not match the file name`;
}

async function validate(path: string): Promise<string | null> {
  const schema = schemaFor(path);
  if (!schema) {
    return `${path}: no schema mapped to this path`;
  }
  const raw = JSON.parse(await readFile(path, "utf8"));
  const result = schema.safeParse(raw);
  if (result.success) {
    return fileNameIssue(path, raw);
  }
  return `${path}:\n${result.error.issues
    .map((i) => `  ${i.path.join(".") || "(root)"}: ${i.message}`)
    .join("\n")}`;
}

const args = process.argv.slice(2);
const paths = args.length
  ? args
  : [
      ...new Glob("data/days/**/*.json").scanSync("."),
      ...new Glob("data/diet-chart/*.json").scanSync("."),
      ...new Glob("data/targets/*.json").scanSync("."),
      ...new Glob("data/labs/*.json").scanSync("."),
      ...[
        "data/foods.json",
        "data/measures.json",
        "data/dishes.json",
        "data/profile.json",
      ].filter((p) => existsSync(p)),
    ];

const failures = (await Promise.all(paths.map(validate))).filter(
  (f): f is string => f !== null
);

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(`${paths.length} file(s) valid`);
