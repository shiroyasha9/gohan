// One-time Google Health sign-in for fitbit-sync. Run it by hand in a
// terminal, from the data repo root:
//   bun .gohan/apps/scripts/src/fitbit-auth.ts
// Uses the "Web Server" OAuth client and https://www.google.com redirect from
// https://developers.google.com/health/setup: after consent the browser lands
// on google.com with the code in its address bar, and the owner pastes that
// address here. Stores the refresh token in ~/.config/gohan/google-health.json
// (mode 600), then checks the Google Health account is linked.
import { randomBytes } from "node:crypto";
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { HEALTH_SCOPES } from "@gohan/core";
import { spawnSync } from "bun";
import {
  accessToken,
  CONFIG_PATH,
  codeFromRedirect,
  type HealthConfig,
  healthRequest,
  loadConfig,
  missingScopes,
  NotLinkedError,
  postToken,
  REDIRECT_URI,
  saveConfig,
} from "./google-health.ts";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";

// One line reader for the whole run. Its iterator buffers lines, so pasted
// or piped answers that arrive early are not lost.
const terminal = createInterface({ input: stdin });
const lines = terminal[Symbol.asyncIterator]();

async function ask(question: string): Promise<string> {
  stdout.write(`${question} `);
  const next = await lines.next();
  const answer = next.done ? "" : String(next.value).trim();
  if (!answer) {
    console.error("Nothing entered; stopping.");
    process.exit(1);
  }
  return answer;
}

async function credentials(): Promise<HealthConfig> {
  const saved = await loadConfig();
  if (saved.clientId && saved.clientSecret) {
    console.log(`Using the OAuth client in ${CONFIG_PATH}.`);
    return {
      ...saved,
      clientId: saved.clientId,
      clientSecret: saved.clientSecret,
    };
  }
  console.log(
    `No OAuth client in ${CONFIG_PATH} yet. Paste it from Google Cloud console > APIs & Services > Credentials.`
  );
  const config = {
    ...saved,
    clientId: await ask("Client ID:"),
    clientSecret: await ask("Client secret:"),
  };
  await saveConfig(config);
  console.log(`Saved to ${CONFIG_PATH} (owner-only).`);
  return config;
}

async function main() {
  const config = await credentials();
  const state = randomBytes(16).toString("hex");
  const url = `${AUTH_URL}?${new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: REDIRECT_URI,
    response_type: "code",
    access_type: "offline",
    // Always ask, so Google sends a new refresh token on every run.
    prompt: "consent",
    scope: HEALTH_SCOPES.join(" "),
    state,
  })}`;

  console.log(
    "\nOpen this address, sign in with the Google account in the Google Health app, and allow all three permissions:\n"
  );
  console.log(url);
  if (!process.env.SSH_CONNECTION) {
    spawnSync(["open", url]);
  }
  console.log(
    "\nGoogle then sends the browser to google.com. Copy the whole address from the address bar (it contains code=...)."
  );
  const code = codeFromRedirect(await ask("Paste it here:"), state);

  const token = await postToken({
    code,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    redirect_uri: REDIRECT_URI,
    grant_type: "authorization_code",
  });
  if (!token.refresh_token) {
    throw new Error(
      `No refresh token from Google (HTTP ${token.status}${token.error ? `, ${token.error}` : ""}). Codes work once and expire in minutes; run again.`
    );
  }
  // Google's consent screen lets each permission be unticked; sync needs all.
  const missing = missingScopes(token.scope);
  if (missing.length > 0) {
    throw new Error(
      `Google did not grant ${missing.join(", ")}. Run again and tick every permission on Google's screen.`
    );
  }
  const now = new Date();
  await saveConfig({
    ...config,
    refreshToken: token.refresh_token,
    authorizedAt: now.toISOString(),
    ...(token.refresh_token_expires_in && {
      refreshTokenExpiresAt: new Date(
        now.getTime() + token.refresh_token_expires_in * 1000
      ).toISOString(),
    }),
  });
  console.log(`\nSigned in. Refresh token saved to ${CONFIG_PATH}.`);
  if (token.refresh_token_expires_in) {
    const days = Math.round(token.refresh_token_expires_in / 86_400);
    console.log(
      `Google says it expires in about ${days} days: the OAuth app is in Testing mode. Publish it to Production to stop the weekly re-sign-in, or rerun this script when sync says so.`
    );
  }

  try {
    await healthRequest(
      await accessToken({ ...config, refreshToken: token.refresh_token }),
      "/identity"
    );
    console.log(
      'Linked: the Google Health account is ready. Say "sync fitbit" in a gohan thread.'
    );
  } catch (error) {
    if (error instanceof NotLinkedError) {
      console.log(
        "Not linked: this Google account has no Google Health profile yet. Open the Google Health app on the phone, sign in with this same account, finish its setup, then run this script again."
      );
      process.exit(2);
    }
    throw error;
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  } finally {
    terminal.close();
  }
}
