import { base64UrlToBytes, bytesToBase64Url, constantTimeEqual, randomBytes } from "./base64url";

const encoder = new TextEncoder();

export interface SessionPayload {
  /** user id */
  uid: number;
  /** session version from the users row; bumping it revokes every existing cookie */
  v: number;
  /** issued at, unix seconds */
  iat: number;
  /** expires at, unix seconds */
  exp: number;
}

export async function hmacSha256(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(data));
  return bytesToBase64Url(new Uint8Array(signature));
}

export async function createSessionToken(secret: string, payload: SessionPayload): Promise<string> {
  const encoded = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const signature = await hmacSha256(secret, `session:${encoded}`);
  return `${encoded}.${signature}`;
}

function isSessionPayload(value: unknown): value is SessionPayload {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    Number.isSafeInteger(candidate.uid) &&
    Number.isSafeInteger(candidate.v) &&
    Number.isSafeInteger(candidate.iat) &&
    Number.isSafeInteger(candidate.exp)
  );
}

export async function verifySessionToken(
  secret: string,
  token: string,
  nowSeconds: number,
  clockSkewSeconds = 300,
): Promise<SessionPayload | null> {
  const parts = token.split(".");
  if (parts.length !== 2) {
    return null;
  }
  const [encoded, suppliedSignature] = parts as [string, string];
  if (encoded.length === 0 || suppliedSignature.length === 0) {
    return null;
  }

  const expectedSignature = await hmacSha256(secret, `session:${encoded}`);
  let suppliedBytes: Uint8Array<ArrayBuffer>;
  let expectedBytes: Uint8Array<ArrayBuffer>;
  try {
    suppliedBytes = base64UrlToBytes(suppliedSignature);
    expectedBytes = base64UrlToBytes(expectedSignature);
  } catch {
    return null;
  }
  if (!constantTimeEqual(suppliedBytes, expectedBytes)) {
    return null;
  }

  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(encoded)));
  } catch {
    return null;
  }
  if (!isSessionPayload(payload)) {
    return null;
  }
  if (payload.uid <= 0 || payload.v < 0 || payload.exp <= nowSeconds || payload.iat > nowSeconds + clockSkewSeconds) {
    return null;
  }
  return payload;
}

/**
 * CSRF token bound to a browser-held random seed (login/install) or to the
 * current session token (authenticated admin forms).
 */
export async function createCsrfToken(secret: string, binding: string): Promise<string> {
  return hmacSha256(secret, `csrf:${binding}`);
}

export async function verifyCsrfToken(secret: string, binding: string, supplied: string): Promise<boolean> {
  if (supplied.length === 0) {
    return false;
  }
  const expected = await createCsrfToken(secret, binding);
  try {
    return constantTimeEqual(base64UrlToBytes(supplied), base64UrlToBytes(expected));
  } catch {
    return false;
  }
}

export function createRandomToken(byteLength = 32): string {
  return bytesToBase64Url(randomBytes(byteLength));
}
