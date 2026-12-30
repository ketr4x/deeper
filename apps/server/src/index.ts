import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { authOptions } from './auth.js';

const envPath = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(envPath)) loadEnvFile(envPath);
const app = await createApp(undefined, undefined, {
  ...authOptions(process.env),
  capacity: Number(process.env.PAINT_CAPACITY || 100),
  refillMs: Number(process.env.PAINT_REFILL_SECONDS || 30) * 1000,
});
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => void app.close());
console.log(
  'Deeper listening at',
  await app.listen({
    port: Number(process.env.PORT) || 3001,
    host: process.env.HOST || '127.0.0.1',
  }),
);
