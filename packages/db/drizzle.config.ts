import { config } from 'dotenv';
config({ path: ['../../.env', '.env'], quiet: true });
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: './migrations',
  dbCredentials: {
    url:
      process.env.DATABASE_URL_DIRECT ||
      process.env.DATABASE_URL ||
      'postgres://gk:gk@localhost:5432/gurukulam',
  },
  strict: true,
  verbose: true,
});
