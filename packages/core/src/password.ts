import { base64UrlToBytes, bytesToBase64Url, constantTimeEqual, randomBytes } from "./base64url";

/**
 * Password storage for fresh installations only.
 *
 * Typecho's legacy phpass (`$P$` / `$T$`), bcrypt and md5 hashes are intentionally
 * unsupported: migration of old data is out of scope. We use PBKDF2-HMAC-SHA256
 * through WebCrypto so it runs inside the SiteDO without native dependencies.
 *
 * Format: pbkdf2_sha256$<iterations>$<salt base64url>$<derived key base64url>
 * Iterations are part of the stored value, so a future cost increase can rehash
 * transparently at the next successful login instead of locking the admin out.
 *
 * Cloudflare Workers production WebCrypto rejects PBKDF2 iteration counts
 * above 100000 ("iteration counts above 100000 are not supported"), so both
 * the default and maximum are capped at 100000.
 */

export const PASSWORD_ALGORITHM = "pbkdf2_sha256";
export const DEFAULT_PBKDF2_ITERATIONS = 100_000;
export const MIN_PBKDF2_ITERATIONS = 1_000;
export const MAX_PBKDF2_ITERATIONS = 100_000;

const SALT_BYTES = 16;
const DERIVED_BITS = 256;
const encoder = new TextEncoder();

export interface PasswordHashOptions {
  iterations?: number;
}

export interface PasswordVerifyResult {
  valid: boolean;
  needsRehash: boolean;
}

function assertIterations(iterations: number): void {
  if (!Number.isInteger(iterations) || iterations < MIN_PBKDF2_ITERATIONS || iterations > MAX_PBKDF2_ITERATIONS) {
    throw new RangeError(`PBKDF2 iterations must be an integer between ${MIN_PBKDF2_ITERATIONS} and ${MAX_PBKDF2_ITERATIONS}`);
  }
}

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const keyMaterial = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    keyMaterial,
    DERIVED_BITS,
  );
  return new Uint8Array(bits);
}

export async function hashPassword(password: string, options: PasswordHashOptions = {}): Promise<string> {
  const iterations = options.iterations ?? DEFAULT_PBKDF2_ITERATIONS;
  assertIterations(iterations);
  if (password.length === 0) {
    throw new RangeError("Password must not be empty");
  }

  const salt = randomBytes(SALT_BYTES);
  const derived = await derive(password, salt, iterations);
  return `${PASSWORD_ALGORITHM}$${iterations}$${bytesToBase64Url(salt)}$${bytesToBase64Url(derived)}`;
}

const HASH_PATTERN = /^pbkdf2_sha256\$(\d{1,7})\$([A-Za-z0-9_-]+)\$([A-Za-z0-9_-]+)$/;

export async function verifyPassword(
  password: string,
  stored: string,
  options: PasswordHashOptions = {},
): Promise<PasswordVerifyResult> {
  const match = HASH_PATTERN.exec(stored);
  if (!match) {
    return { valid: false, needsRehash: false };
  }

  const iterations = Number.parseInt(match[1]!, 10);
  let salt: Uint8Array<ArrayBuffer>;
  let expected: Uint8Array<ArrayBuffer>;
  try {
    salt = base64UrlToBytes(match[2]!);
    expected = base64UrlToBytes(match[3]!);
  } catch {
    return { valid: false, needsRehash: false };
  }

  if (
    !Number.isInteger(iterations) ||
    iterations < MIN_PBKDF2_ITERATIONS ||
    iterations > MAX_PBKDF2_ITERATIONS ||
    salt.length !== SALT_BYTES ||
    expected.length !== DERIVED_BITS / 8
  ) {
    return { valid: false, needsRehash: false };
  }

  const actual = await derive(password, salt, iterations);
  const valid = constantTimeEqual(actual, expected);
  const target = options.iterations ?? DEFAULT_PBKDF2_ITERATIONS;
  return { valid, needsRehash: valid && iterations < target };
}

export function parsePasswordIterations(stored: string): number | null {
  const match = HASH_PATTERN.exec(stored);
  if (!match) {
    return null;
  }
  const iterations = Number.parseInt(match[1]!, 10);
  return Number.isInteger(iterations) ? iterations : null;
}
