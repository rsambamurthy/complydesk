/**
 * The browser-test server: a clean database (only one whose name ends in _e2e), migrations, the demo seed, then the
 * API with the built web app. Started by playwright.config.ts.
 */
const url = process.env.DATABASE_URL ?? '';
if (!/_e2e(\?|$)/.test(url)) { console.error('Refusing to reset a database whose name does not end in _e2e'); process.exit(1); }
const { pool } = await import('../src/lib/core.js');
await pool.query('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; DROP SCHEMA IF EXISTS pgboss CASCADE; CREATE SCHEMA public;');
const { migrate, seedCatalogue } = await import('../src/db/migrate.js');
await migrate(); await seedCatalogue();
await (await import('../src/db/seed.js')).seedDemo();
await import('../src/index.js');
