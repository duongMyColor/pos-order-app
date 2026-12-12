import { defineConfig } from 'drizzle-kit';

// Sinh file SQL vào migrations/, áp dụng bằng `wrangler d1 migrations apply` (DB-07).
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/db/schema.ts',
  out: './migrations',
});
