/**
 * Background work on pg-boss through the Integrata server kit: each job runs once across all instances, so two
 * replicas never send the same reminder twice. Times are India time (the kit's default zone).
 *
 * Nightly re-sync of every workspace's calendar: provisional dates, a new FY starting on 1 April and director KYC
 * cycles move with the date even when nobody edits anything.
 */
import { createJobs } from '@integrata/server-kit';
import { db, env, logger, schema } from './lib/core.js';
import { syncTenant } from './compliance/sync.js';
import { runAll as runReminders } from './services/reminders.js';
import { purgeUnused } from './services/extract.js';
import { runMonthlyReports } from './services/clientReport.js';
import { runWhatsappReminders } from './services/messaging.js';
import { runRenewalReminders } from './services/subscription.js';
import { deliver, useQueue } from './services/integrations.js';
import { runDaily as runWatch } from './services/watch.js';

export async function nightly() {
  const ts = await db.select({ id: schema.tenants.id }).from(schema.tenants);
  for (const t of ts) await syncTenant(t.id);
  await purgeUnused();
}

/** JOBS=off runs nothing on a schedule (tests, one-off scripts). */
export const jobs = createJobs({ databaseUrl: env.databaseUrl, enabled: process.env.JOBS !== 'off', logger });

// Sends are logged per day (reminder_log, message_log, client_reports), so a retry never repeats one already sent.
const daily = { policy: 'singleton' as const, retryLimit: 2, retryDelay: 300, expireInSeconds: 1800 };
jobs.defineJob('calendar.nightly', () => nightly(), daily);
jobs.defineJob('reminders.email', async () => { await runReminders(); }, daily);
jobs.defineJob('reminders.whatsapp', async () => { await runWhatsappReminders(); }, daily);
jobs.defineJob('subscription.renewals', async () => { await runRenewalReminders(); }, daily);
jobs.defineJob('watch.daily', async () => { await runWatch(); }, daily);         // MCA Watch: server sources + reading
jobs.defineJob('reports.monthly', async () => { await runMonthlyReports(); }, daily); // sends only on the 1st

// Webhook deliveries: one job per attempt; retries are new attempts at the kit's delays (services/integrations.ts).
jobs.defineJob<{ id: string }>('webhook.deliver', ({ id }) => deliver(id), { retryLimit: 0, expireInSeconds: 60 });
useQueue(async (id, startAfter) => { await jobs.enqueue('webhook.deliver', { id }, { singletonKey: id, startAfter }); });

export async function startJobs() {
  await jobs.start([
    { name: 'calendar.nightly', cron: '0 2 * * *' },      // 02:00 IST
    { name: 'reminders.email', cron: '30 8 * * *' },      // 08:30 IST, after the re-sync
    { name: 'reports.monthly', cron: '0 9 * * *' },       // 09:00 IST
    { name: 'subscription.renewals', cron: '30 9 * * *' },// 09:30 IST
    { name: 'reminders.whatsapp', cron: '0 10 * * *' },   // 10:00 IST
    { name: 'watch.daily', cron: '0 7 * * *' },           // 07:00 IST
  ]);
}
