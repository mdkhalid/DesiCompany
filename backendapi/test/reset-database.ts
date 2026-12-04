import { DataSource } from 'typeorm';

/**
 * Empties every table in the public schema.
 *
 * E2E specs share one database and write rows that other tables reference
 * (wallets, notifications, loyalty entries, ...), so deleting rows entity by
 * entity runs into foreign keys. TRUNCATE ... CASCADE clears the dependants in
 * one statement and gives each spec a clean starting point.
 */
export async function resetDatabase(dataSource: DataSource): Promise<void> {
  const rows = await dataSource.query<Array<{ table_name: string }>>(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
  );

  const tables = rows
    .map(({ table_name }) => table_name)
    .filter((name) => name !== 'migrations')
    .map((name) => `"public"."${name.replace(/"/g, '""')}"`);

  if (tables.length === 0) return;

  await dataSource.query(
    `TRUNCATE TABLE ${tables.join(', ')} RESTART IDENTITY CASCADE`,
  );
}
