import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { reviewOptions, runReview } from "./review.ts";

const TEMPLATE = join(import.meta.dir, "../../../skills/review/template.html");

// JSON inside <script> must not close the tag early.
function scriptSafe(value: unknown): string {
  return JSON.stringify(value)
    .replaceAll("<", "\\u003c")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { ...reviewOptions, insight: { type: "string", multiple: true } },
});

const report = await runReview(values);
// No path given: a fresh private folder, so nothing else on the machine can
// plant or read the page at a predictable name in the shared temp folder.
const out = positionals[0]
  ? resolve(positionals[0])
  : join(
      await mkdtemp(join(tmpdir(), "gohan-review-")),
      `review-${report.window.from}-to-${report.window.to}.html`
    );
const template = await readFile(TEMPLATE, "utf8");
const html = template
  .replace("__GOHAN_DATA__", () => scriptSafe(report))
  .replace("__GOHAN_INSIGHTS__", () => scriptSafe(values.insight ?? []));
await writeFile(out, html);
console.log(out);
