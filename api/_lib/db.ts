import { neon } from '@neondatabase/serverless';

export function getSql() {
  const databaseUrl = process.env['DATABASE_URL'];
  if (!databaseUrl) {
    throw new Error('DATABASE_URL environment variable is not configured.');
  }
  return neon(databaseUrl);
}
