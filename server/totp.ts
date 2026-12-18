import crypto from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function encodeBase32(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';

  for (let i = 0; i < buffer.length; i += 1) {
    value = (value << 8) | buffer[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return output;
}

function decodeBase32(raw: string): Buffer {
  const cleaned = raw.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (let i = 0; i < cleaned.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

export function generateTotpSecret(): string {
  return encodeBase32(crypto.randomBytes(20));
}

export function buildOtpAuthUri(username: string, secretBase32: string): string {
  const issuer = 'Fresh Breath';
  const encIssuer = encodeURIComponent(issuer);
  const account = encodeURIComponent(`${issuer}:${username}`);
  return `otpauth://totp/${account}?secret=${encodeURIComponent(secretBase32)}&issuer=${encIssuer}&algorithm=SHA1&digits=6&period=30`;
}

function computeTotpAtCounter(secretBytes: Buffer, counter: number): string {
  const counterBuf = Buffer.alloc(8);
  const high = Math.floor(counter / 0x100000000);
  const low = counter >>> 0;
  counterBuf.writeUInt32BE(high, 0);
  counterBuf.writeUInt32BE(low, 4);

  const hmac = crypto.createHmac('sha1', secretBytes).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binaryCode =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  return String(binaryCode % 1_000_000).padStart(6, '0');
}

/**
 * Verifies a 6-digit RFC 6238 TOTP code against a Base32 secret with +/- 2 steps (+/- 60s) window.
 */
export function verifyTotpCode(secretBase32: string, rawCode: string, nowMs = Date.now()): boolean {
  const sanitized = rawCode.replace(/\s+/g, '').trim();
  if (!/^\d{6}$/.test(sanitized)) return false;

  const secretBytes = decodeBase32(secretBase32);
  if (secretBytes.length === 0) return false;

  const currentCounter = Math.floor(nowMs / 1000 / 30);
  const providedBuf = Buffer.from(sanitized, 'utf8');

  let matched = false;
  for (let delta = -2; delta <= 2; delta += 1) {
    const candidateCounter = currentCounter + delta;
    if (candidateCounter < 0) continue;
    const candidate = computeTotpAtCounter(secretBytes, candidateCounter);
    const candidateBuf = Buffer.from(candidate, 'utf8');
    if (
      candidateBuf.length === providedBuf.length &&
      crypto.timingSafeEqual(candidateBuf, providedBuf)
    ) {
      matched = true;
    }
  }
  return matched;
}

export function buildTotpMismatchMessage(
  clientNowMs: unknown,
  serverNowMs = Date.now(),
): string {
  const serverIso = new Date(serverNowMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
  if (typeof clientNowMs === 'number' && Number.isFinite(clientNowMs)) {
    const diffSec = Math.round((clientNowMs - serverNowMs) / 1000);
    if (Math.abs(diffSec) >= 45) {
      const clientIso = new Date(clientNowMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
      return `Invalid 6-digit Authenticator code: server UTC (${serverIso}) and browser UTC (${clientIso}) differ by ${Math.abs(diffSec)}s. Sync system UTC time on your PC/server and Authenticator device.`;
    }
  }
  return `Invalid 6-digit Authenticator code for UTC ${serverIso}. Check automatic date/time sync on both your PC and phone, and ensure you are reading the newest QR entry.`;
}
