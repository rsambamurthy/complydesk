/** The one secret box (server kit `secretBox`, SECRETS_KEY): two-factor secrets and webhook signing secrets. */
import { secretBox } from '@integrata/server-kit';
import { env, HttpError } from './core.js';

export const box = secretBox(process.env.SECRETS_KEY, (process.env.SECRETS_KEY_PREVIOUS ?? '').split(',').filter(Boolean),
  env.isProd ? {} : { devFallback: 'complydesk-development-only' });
export const secretsAvailable = () => !!process.env.SECRETS_KEY || !env.isProd;
export function assertSecrets(what: string) {
  if (!secretsAvailable()) throw new HttpError(503, `${what} isn’t available yet: Integrata has to set SECRETS_KEY on the server.`);
}
