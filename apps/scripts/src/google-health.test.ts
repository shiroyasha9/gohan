import { describe, expect, test } from "bun:test";
import { mkdtemp, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HEALTH_SCOPES } from "@gohan/core";
import {
  codeFromRedirect,
  loadConfig,
  missingScopes,
  saveConfig,
} from "./google-health.ts";

const config = { clientId: "id", clientSecret: "secret", refreshToken: "rt" };
// Permission bits only, without the file-type bits.
const mode = async (path: string) => (await stat(path)).mode % 0o1000;

describe("saveConfig", () => {
  test("creates the folder 700 and the file 600", async () => {
    const path = join(
      await mkdtemp(join(tmpdir(), "gohan-test-")),
      "gohan",
      "google-health.json"
    );
    await saveConfig(config, path);
    expect(await mode(join(path, ".."))).toBe(0o700);
    expect(await mode(path)).toBe(0o600);
    expect(await loadConfig(path)).toEqual(config);
  });

  test("replaces a world-readable file with an owner-only one", async () => {
    const path = join(
      await mkdtemp(join(tmpdir(), "gohan-test-")),
      "google-health.json"
    );
    await writeFile(path, "{}", { mode: 0o644 });
    await saveConfig(config, path);
    expect(await mode(path)).toBe(0o600);
    expect(await loadConfig(path)).toEqual(config);
  });
});

describe("codeFromRedirect", () => {
  const ok = "https://www.google.com/?state=abc&code=4/0Ab&scope=x";

  test("takes the code from the pasted google.com address", () => {
    expect(codeFromRedirect(ok, "abc")).toBe("4/0Ab");
  });

  test("refuses another sign-in's state, a bare code, or another site", () => {
    expect(() => codeFromRedirect(ok, "xyz")).toThrow("different sign-in");
    expect(() => codeFromRedirect("4/0Ab", "abc")).toThrow("whole address");
    expect(() =>
      codeFromRedirect("https://evil.example/?state=abc&code=1", "abc")
    ).toThrow("whole address");
  });

  test("passes on Google's error", () => {
    expect(() =>
      codeFromRedirect(
        "https://www.google.com/?error=access_denied&state=abc",
        "abc"
      )
    ).toThrow("access_denied");
  });
});

describe("missingScopes", () => {
  test("names the permissions the owner left unticked", () => {
    expect(missingScopes(HEALTH_SCOPES.join(" "))).toEqual([]);
    expect(missingScopes(HEALTH_SCOPES.slice(0, 2).join(" "))).toEqual([
      "sleep",
    ]);
    expect(missingScopes(undefined)).toEqual([
      "activity_and_fitness",
      "health_metrics_and_measurements",
      "sleep",
    ]);
  });
});
