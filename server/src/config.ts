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
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z
    .string()
    .regex(/^(mailto:.+|https:\/\/.+)$/, 'must be a mailto: address or an https URL')
    .optional(),
});

export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  /** A mailto: address or https URL that push services can use to contact the operator. */
  subject: string;
}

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
  /** Keys for Web Push wicket alerts. Unset means push is disabled. */
  vapid?: VapidConfig;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment: ${problems}`);
  }
  const e = parsed.data;
  const vapidValues = [e.VAPID_PUBLIC_KEY, e.VAPID_PRIVATE_KEY, e.VAPID_SUBJECT].filter(Boolean);
  if (vapidValues.length !== 0 && vapidValues.length !== 3) {
    throw new Error(
      'Invalid environment: set all of VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT, or none',
    );
  }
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
    vapid:
      e.VAPID_PUBLIC_KEY && e.VAPID_PRIVATE_KEY && e.VAPID_SUBJECT
        ? {
            publicKey: e.VAPID_PUBLIC_KEY,
            privateKey: e.VAPID_PRIVATE_KEY,
            subject: e.VAPID_SUBJECT,
          }
        : undefined,
  };
}
