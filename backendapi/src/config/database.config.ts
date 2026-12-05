import { TypeOrmModuleOptions } from '@nestjs/typeorm';

/**
 * TLS options for the database connection.
 *
 * Verification is ON whenever a CA bundle is supplied (DB_SSL_CA, e.g. the
 * Amazon RDS global bundle), and can be forced on/off with
 * DB_SSL_REJECT_UNAUTHORIZED. Without either, the connection stays encrypted
 * but does not verify the server certificate — which is vulnerable to a MITM on
 * the database hop, so production logs a warning.
 */
function databaseSslOptions():
  { rejectUnauthorized: boolean; ca?: string } | false {
  if (process.env.DB_SSL !== 'true') return false;

  // Allow PEM bundles passed through an env var with escaped newlines.
  const ca = process.env.DB_SSL_CA?.replace(/\\n/g, '\n');
  const rejectUnauthorized = process.env.DB_SSL_REJECT_UNAUTHORIZED
    ? process.env.DB_SSL_REJECT_UNAUTHORIZED === 'true'
    : Boolean(ca);

  if (process.env.NODE_ENV === 'production' && !rejectUnauthorized) {
    console.warn(
      '[DB] DB_SSL is on but certificate verification is OFF. Set DB_SSL_CA ' +
        '(RDS CA bundle) and DB_SSL_REJECT_UNAUTHORIZED=true to verify the server.',
    );
  }

  return { rejectUnauthorized, ...(ca ? { ca } : {}) };
}

export const databaseConfig = (): TypeOrmModuleOptions => ({
  type: 'postgres',
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  username: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  entities: [__dirname + '/../**/*.entity{.ts,.js}'],
  migrations: [__dirname + '/../database/migrations/*{.ts,.js}'],
  // E2E tests run against a throwaway database with no baseline migration
  // (migrations only cover platform-fee tables), so the schema must be built
  // from entity metadata. Production never synchronizes.
  synchronize:
    process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test',
  migrationsRun: process.env.NODE_ENV === 'production',
  logging: process.env.NODE_ENV !== 'production',
  extra: {
    max: parseInt(process.env.DB_POOL_MAX || '20', 10),
    idleTimeoutMillis: parseInt(process.env.DB_IDLE_TIMEOUT || '30000', 10),
    connectionTimeoutMillis: parseInt(
      process.env.DB_CONNECTION_TIMEOUT || '5000',
      10,
    ),
    ...(process.env.DB_SSL === 'true'
      ? {
          ssl: databaseSslOptions(),
        }
      : {}),
  },
});

export const readReplicaConfig = (): TypeOrmModuleOptions | null => {
  const host = process.env.DB_READ_HOST;
  if (!host) return null;

  return {
    type: 'postgres',
    host,
    port: Number(process.env.DB_READ_PORT || process.env.DB_PORT || 5432),
    username: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    entities: [__dirname + '/../**/*.entity{.ts,.js}'],
    synchronize: false,
    migrationsRun: false,
    logging: false,
    ...(process.env.DB_SSL === 'true'
      ? {
          ssl: databaseSslOptions(),
        }
      : {}),
    extra: {
      max: parseInt(process.env.DB_READ_POOL_MAX || '40', 10),
      idleTimeoutMillis: parseInt(process.env.DB_IDLE_TIMEOUT || '30000', 10),
      connectionTimeoutMillis: parseInt(
        process.env.DB_CONNECTION_TIMEOUT || '5000',
        10,
      ),
    },
  };
};
