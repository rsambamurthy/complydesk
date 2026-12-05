/**
 * Two-factor authentication for staff (authenticator app), as VendorGate does it, on the Integrata server kit:
 * TOTP from `newTotp` / `verifyTotp`, the secret sealed with SECRETS_KEY (`secretBox`), ten one-time recovery codes
 * kept as sha256. Routes: routes/auth.ts (sign-in step, set-up, turn off) and routes/admin.ts (reset).
 */
import { randomBytes } from 'node:crypto';
import { newTotp, verifyTotp } from '@integrata/server-kit';
import { sha256 } from './core.js';
import { assertSecrets, box, secretsAvailable } from './secrets.js';

export const twoFactorAvailable = secretsAvailable;

export async function startSetup(email: string, workspace: string) {
  assertSecrets('Two-factor authentication');
  const t = await newTotp({ issuer: 'ComplyDesk', account: `${email} (${workspace})` });
  return { sealed: box.seal(t.secret), qr: t.qrDataUrl, secret: t.secret };
}

/** Is this code right — a 6-digit app code, or (when `recovery` is given) one unused recovery code? */
export function checkCode(sealed: string | null, code: string, recovery?: string[]): { ok: boolean; usedRecovery?: string } {
  const clean = code.replace(/[\s-]/g, '').toUpperCase();
  if (sealed && /^\d{6}$/.test(clean) && verifyTotp(box.open(sealed), clean)) return { ok: true };
  if (recovery && clean.length >= 8) {
    const h = sha256(clean);
    if (recovery.includes(h)) return { ok: true, usedRecovery: h };
  }
  return { ok: false };
}

/** Ten recovery codes like 7KQ2-M9XD, shown once; store `hashes`. */
export function newRecoveryCodes() {
  const codes = Array.from({ length: 10 }, () => {
    const s = randomBytes(6).toString('base64').replace(/[^A-Z0-9]/gi, '').toUpperCase().padEnd(8, 'X').slice(0, 8);
    return `${s.slice(0, 4)}-${s.slice(4)}`;
  });
  return { codes, hashes: codes.map((c) => sha256(c.replace('-', ''))) };
}
