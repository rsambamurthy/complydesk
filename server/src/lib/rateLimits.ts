/**
 * Request limits (the Integrata server kit's `rateLimit`, VendorGate's numbers). Per instance, in memory.
 * Off for the browser-test / smoke server (E2E_NO_RATE_LIMITS=true, ignored in production), which signs in dozens of
 * times; wrong passwords and codes are still counted per account (routes/auth.ts).
 */
import type { RequestHandler } from 'express';
import { rateLimit } from '@integrata/server-kit';
import { env } from './core.js';

const off = process.env.E2E_NO_RATE_LIMITS === 'true' && !env.isProd;
const limit = (o: Parameters<typeof rateLimit>[0]): RequestHandler => (off ? (_q, _s, next) => next() : rateLimit(o));

/** Sign-in and the two-factor step: 20 tries / 15 min per network. */
export const signInLimit = limit({ windowMs: 15 * 60_000, max: 20, key: (req) => `signin|${req.ip}` });
/** Two-factor set-up and turning off, email verification. */
export const sensitiveLimit = limit({ windowMs: 15 * 60_000, max: 10, key: (req) => `sensitive|${req.ip}` });
/** New workspaces: 5 / hour per network. */
export const signUpLimit = limit({ windowMs: 3600_000, max: 5, key: (req) => `signup|${req.ip}`, message: 'Too many sign-ups from this network. Try again in an hour.' });
/** As-you-type checks (workspace code on the sign-up page). */
export const lookupLimit = limit({ windowMs: 60_000, max: 60, key: (req) => `lookup|${req.ip}` });
/** Everything under /api: 300 / min per network. */
export const apiLimit = limit({ windowMs: 60_000, max: 300, key: (req) => `api|${req.ip}` });
