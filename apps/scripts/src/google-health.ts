// Google Health API access shared by fitbit-auth and fitbit-sync: the
// credentials file, token refresh, and authorized requests. Never print a
// token or the client secret.
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, mkdir, open, readFile, rename, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import {
  HEALTH_SCOPES,
  type HealthErrorBody,
  isAccountNotLinked,
} from "@gohan/core";

export const CONFIG_PATH = join(
  homedir(),
  ".config",
  "gohan",
  "google-health.json"
);
export const TOKEN_URL = "https://oauth2.googleapis.com/token";
export const API_BASE = "https://health.googleapis.com/v4/users/me";
// The redirect https://developers.google.com/health/setup documents for a
// "Web Server" client: Google lands the browser on google.com with the code.
export const REDIRECT_URI = "https://www.google.com";

export interface HealthConfig {
  // When fitbit-auth last stored a refresh token.
  authorizedAt?: string;
  clientId: string;
  clientSecret: string;
  refreshToken?: string;
  // When Google said the refresh token expires; Google only says so while
  // the OAuth app is in Testing mode.
  refreshTokenExpiresAt?: string;
}

// The file is made owner-only before it is read, whatever made it.
export async function loadConfig(
  path = CONFIG_PATH
): Promise<Partial<HealthConfig>> {
  if (!existsSync(path)) {
    return {};
  }
  await chmod(path, 0o600);
  return JSON.parse(await readFile(path, "utf8"));
}

// Owner-only: the folder 700, the file 600. The secrets go into a new file
// created 600, which then replaces the old one, so they are never in a file
// with looser permissions, even for a moment.
export async function saveConfig(
  config: HealthConfig,
  path = CONFIG_PATH
): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await chmod(dirname(path), 0o700);
  const temp = `${path}.${randomBytes(6).toString("hex")}.tmp`;
  const file = await open(temp, "wx", 0o600);
  try {
    await file.writeFile(`${JSON.stringify(config, null, 2)}\n`);
    await file.sync();
  } finally {
    await file.close();
  }
  try {
    await rename(temp, path);
  } catch (error) {
    await unlink(temp).catch(() => undefined);
    throw error;
  }
}

// The code from the google.com address the owner pastes after consent. The
// address must carry this run's `state`, so an old or planted link is
// refused (https://developers.google.com/identity/protocols/oauth2/web-server).
export function codeFromRedirect(pasted: string, state: string): string {
  const url = URL.canParse(pasted) ? new URL(pasted) : null;
  if (url?.origin !== REDIRECT_URI) {
    throw new Error(
      "Paste the whole address from the browser's address bar, starting with https://www.google.com/"
    );
  }
  const error = url.searchParams.get("error");
  if (error) {
    throw new Error(`Google returned an error: ${error}`);
  }
  if (url.searchParams.get("state") !== state) {
    throw new Error("That address is from a different sign-in; run again.");
  }
  const code = url.searchParams.get("code");
  if (!code) {
    throw new Error("No code in that address.");
  }
  return code;
}

// The short names of the requested scopes missing from the token
// response's `scope`: Google lets the owner untick each one.
export function missingScopes(granted: string | undefined): string[] {
  const have = new Set((granted ?? "").split(" "));
  return HEALTH_SCOPES.filter((scope) => !have.has(scope)).map((scope) =>
    scope.replace(/^.*googlehealth\.|\.readonly$/g, "")
  );
}

export class AuthError extends Error {}
export class NotLinkedError extends Error {}

export interface TokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
  expires_in?: number;
  refresh_token?: string;
  refresh_token_expires_in?: number;
  scope?: string;
}

export async function postToken(
  params: Record<string, string>
): Promise<TokenResponse & { status: number }> {
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
  });
  const body = (await response.json().catch(() => ({}))) as TokenResponse;
  return { ...body, status: response.status };
}

// A fresh access token from the stored refresh token. An expired or revoked
// refresh token comes back as HTTP 400/401 (`invalid_grant`).
export async function accessToken(config: HealthConfig): Promise<string> {
  if (!config.refreshToken) {
    throw new AuthError("no refresh token stored");
  }
  const token = await postToken({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    refresh_token: config.refreshToken,
    grant_type: "refresh_token",
  });
  if (token.status === 400 || token.status === 401) {
    throw new AuthError(token.error ?? `HTTP ${token.status}`);
  }
  if (!token.access_token) {
    throw new Error(`token refresh failed: HTTP ${token.status}`);
  }
  return token.access_token;
}

// GET or POST against the API. ACCOUNT_NOT_LINKED and 401 get their own
// errors; any other failure names the HTTP status and Google's message.
export async function healthRequest<T>(
  token: string,
  path: string,
  body?: unknown
): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      ...(body !== undefined && { "Content-Type": "application/json" }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const json = await response.json().catch(() => ({}));
  if (response.ok) {
    return json as T;
  }
  const error = json as HealthErrorBody;
  if (isAccountNotLinked(error)) {
    throw new NotLinkedError(error.error?.message ?? "account not linked");
  }
  if (response.status === 401) {
    throw new AuthError(error.error?.message ?? "HTTP 401");
  }
  throw new Error(
    `${path}: HTTP ${response.status} ${error.error?.status ?? ""} ${error.error?.message ?? ""}`.trim()
  );
}
