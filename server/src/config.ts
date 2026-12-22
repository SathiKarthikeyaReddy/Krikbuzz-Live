import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  GROQ_API_KEY: z.string().min(1),
  GROQ_MODEL: z.string().min(1).default('llama-3.3-70b-versatile'),
  GROQ_COMMENTARY_MODEL: z.string().min(1).default('llama-3.1-8b-instant'),
  LLM_BACKGROUND_PER_MINUTE: z.coerce.number().int().min(0).default(24),
  LLM_INTERACTIVE_PER_MINUTE: z.coerce.number().int().min(0).default(10),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  ADMIN_EMAIL: z.email().optional(),
  ADMIN_PASSWORD: z.string().min(8).optional(),
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  SIM_INTERVAL_MS: z.coerce.number().int().min(50).default(3000),
  SIMULATOR: z.enum(['on', 'off']).default('on'),
  REDIS_URL: z.string().optional(),
  TRUST_PROXY: z.coerce.number().int().min(0).default(1),
});

export interface Config {
  databaseUrl: string;
  groqApiKey: string;
  /** Model for chat moderation and Ask the match. */
  groqModel: string;
  /** Smaller, higher-limit model for per-ball commentary and summaries. */
  groqCommentaryModel: string;
  /** Model calls per minute for commentary and summaries. */
  llmBackgroundPerMinute: number;
  /** Model calls per minute for chat moderation and Ask the match. */
  llmInteractivePerMinute: number;
  jwtSecret: string;
  adminEmail?: string;
  adminPassword?: string;
  port: number;
  simIntervalMs: number;
  simulatorEnabled: boolean;
  /** Shares the WebSocket fan-out between instances. Unset means a single instance. */
  redisUrl?: string;
  /** Proxies in front of the app whose X-Forwarded-For entries are trusted. 0 means none. */
  trustProxy: number;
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
    groqApiKey: e.GROQ_API_KEY,
    groqModel: e.GROQ_MODEL,
    groqCommentaryModel: e.GROQ_COMMENTARY_MODEL,
    llmBackgroundPerMinute: e.LLM_BACKGROUND_PER_MINUTE,
    llmInteractivePerMinute: e.LLM_INTERACTIVE_PER_MINUTE,
    jwtSecret: e.JWT_SECRET,
    adminEmail: e.ADMIN_EMAIL,
    adminPassword: e.ADMIN_PASSWORD,
    port: e.PORT,
    simIntervalMs: e.SIM_INTERVAL_MS,
    simulatorEnabled: e.SIMULATOR === 'on',
    redisUrl: e.REDIS_URL || undefined,
    trustProxy: e.TRUST_PROXY,
  };
}
