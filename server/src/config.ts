import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  ADMIN_EMAIL: z.email().optional(),
  ADMIN_PASSWORD: z.string().min(8).optional(),
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  SIM_INTERVAL_MS: z.coerce.number().int().min(50).default(2000),
  SIMULATOR: z.enum(['on', 'off']).default('on'),
});

export interface Config {
  databaseUrl: string;
  jwtSecret: string;
  adminEmail?: string;
  adminPassword?: string;
  port: number;
  simIntervalMs: number;
  simulatorEnabled: boolean;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment: ${problems}`);
  }
  const e = parsed.data;
  return {
    databaseUrl: e.DATABASE_URL,
    jwtSecret: e.JWT_SECRET,
    adminEmail: e.ADMIN_EMAIL,
    adminPassword: e.ADMIN_PASSWORD,
    port: e.PORT,
    simIntervalMs: e.SIM_INTERVAL_MS,
    simulatorEnabled: e.SIMULATOR === 'on',
  };
}
