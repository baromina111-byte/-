/**
 * Signing in with Google. Every channel is connected once by the person, on Google's own page, and
 * leaves one refresh token here. https://developers.google.com/identity/protocols/oauth2/web-server
 */
import { Problem } from "./http.js";

export const SCOPE = {
  manage: "https://www.googleapis.com/auth/youtube",
  read: "https://www.googleapis.com/auth/youtube.readonly",
  numbers: "https://www.googleapis.com/auth/yt-analytics.readonly",
};

const SIGN_IN = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN = "https://oauth2.googleapis.com/token";
const REVOKE = "https://oauth2.googleapis.com/revoke";

/**
 * @typedef {{ id: string, secret: string }} GoogleClient
 * @typedef {{ access_token: string, refresh_token?: string, expires_in: number, scope?: string }} Tokens
 * @typedef {(input: string | URL, init?: any) => Promise<Response>} Fetch
 */

/** What Google's file or the two copied values must look like. @param {string} id @param {string} secret */
export function checkClient(id, secret) {
  if (!/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(id)) throw new Problem("client-id", "클라이언트 ID가 아닙니다. '.apps.googleusercontent.com'으로 끝나는 값을 넣어 주세요.");
  if (!/^[\w-]{20,80}$/.test(secret)) throw new Problem("client-secret", "클라이언트 보안 비밀번호가 아닙니다. 보통 'GOCSPX-'로 시작합니다.");
}

/**
 * Google's page where the person chooses the account and the channel. "consent" makes Google hand out
 * a refresh token every time, "select_account" shows the choice even with one account signed in.
 * @param {{ client: GoogleClient, redirectUri: string, state: string, challenge: string, scopes: string[], prompt: string }} order
 */
export function signInAddress({ client, redirectUri, state, challenge, scopes, prompt }) {
  const address = new URL(SIGN_IN);
  address.search = new URLSearchParams({
    client_id: client.id,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: scopes.join(" "),
    access_type: "offline",
    prompt,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    hl: "ko",
  }).toString();
  return address.href;
}

/** @param {Fetch} fetch @param {GoogleClient} client @param {Record<string, string>} fields @returns {Promise<Tokens>} */
async function ask(fetch, client, fields) {
  const response = await fetch(TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: client.id, client_secret: client.secret, ...fields }).toString(),
  });
  const answer = /** @type {any} */ (await response.json().catch(() => ({})));
  if (response.ok && typeof answer.access_token === "string") return answer;
  const code = String(answer.error ?? "");
  if (code === "invalid_client" || code === "unauthorized_client") throw new Problem("client-refused", "구글이 클라이언트 ID나 보안 비밀번호를 받지 않았습니다. 설정 페이지에서 다시 넣어 주세요.", 409);
  if (code === "invalid_grant") throw new Problem("grant-refused", "구글 로그인이 만료됐거나 취소됐습니다. 채널을 다시 연결해 주세요.", 409);
  if (code === "redirect_uri_mismatch") throw new Problem("redirect-refused", "구글 클라이언트에 리디렉션 주소가 등록돼 있지 않습니다. 설정 페이지의 주소를 그대로 넣어 주세요.", 409);
  throw new Problem("google-down", `구글이 답하지 않습니다(${response.status}). 잠시 뒤 다시 시도해 주세요.`, 502);
}

/** Whether Google knows this pair, asked with a code that cannot be right. @param {Fetch} fetch @param {GoogleClient} client @param {string} redirectUri */
export async function proveClient(fetch, client, redirectUri) {
  try {
    await ask(fetch, client, { grant_type: "authorization_code", code: "4/not-a-code", redirect_uri: redirectUri });
  } catch (error) {
    if (error instanceof Problem && error.code === "grant-refused") return;
    throw error;
  }
}

/** @param {Fetch} fetch @param {GoogleClient} client @param {{ code: string, redirectUri: string, verifier: string }} given */
export const tokensFor = (fetch, client, { code, redirectUri, verifier }) => ask(fetch, client, { grant_type: "authorization_code", code, redirect_uri: redirectUri, code_verifier: verifier });

/** @param {Fetch} fetch @param {GoogleClient} client @param {string} refreshToken */
export const freshAccess = (fetch, client, refreshToken) => ask(fetch, client, { grant_type: "refresh_token", refresh_token: refreshToken });

/** Tells Google to forget the connection. A token Google no longer knows is as good as revoked. @param {Fetch} fetch @param {string} token */
export async function revoke(fetch, token) {
  await fetch(REVOKE, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token }).toString() });
}
