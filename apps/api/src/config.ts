import { Global, Module } from '@nestjs/common';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().positive().default(3001),
  /** Prometheus /metrics on its own port (api and worker). Off by default: dev runs both side by side; the chart sets 9464. */
  METRICS_PORT: z.coerce.number().int().nonnegative().default(0),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  DATABASE_URL: z.url(),
  REDIS_URL: z.url(),
  SMTP_HOST: z.string().min(1),
  SMTP_PORT: z.coerce.number().int().positive(),
  // Secrets: only the worker gets them in production.
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_FROM: z.string().default('Khoster <noreply@mail.mdlmr.fr>'),
  WEB_URL: z.url().default('http://localhost:3000'),
  JWT_SECRET: z.string().min(32),
  /** Access token lifetime in seconds (15 min; shortened in end-to-end tests). */
  JWT_ACCESS_TTL: z.coerce.number().int().positive().default(900),
  // GitHub App (Infisical /khoster/github/*). Optional so that dev runs without it: jobs that need
  // GitHub then fail with a clear error. One installation covers khoster-builds and khoster-gitops.
  GITHUB_APP_ID: z.string().optional(),
  // Empty in .env.example: unset, not 0 (z.coerce turns "" into 0).
  GITHUB_INSTALLATION_ID: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.coerce.number().int().positive().optional(),
  ),
  /** PEM. Literal "\n" sequences are accepted (single-line env files). */
  GITHUB_PRIVATE_KEY: z.string().optional(),
  GITHUB_WEBHOOK_SECRET: z.string().optional(),
  GITHUB_OWNER: z.string().default('mathisdlmr'),
  GITHUB_BUILDS_REPO: z.string().default('khoster-builds'),
  GITHUB_GITOPS_REPO: z.string().default('khoster-gitops'),
  // Garage (S3): uploaded zips, deleted once pushed to khoster-builds.
  S3_ENDPOINT: z.url().default('http://localhost:3900'),
  S3_REGION: z.string().default('garage'),
  S3_ACCESS_KEY_ID: z.string().default(''),
  S3_SECRET_ACCESS_KEY: z.string().default(''),
  S3_UPLOADS_BUCKET: z.string().default('khoster-uploads'),
  /** Worker scratch space for unzipped uploads (an emptyDir in the cluster). */
  WORK_DIR: z.string().optional(),
  /** Read the cluster (Ingress hosts) before accepting a hostname. Off in dev and tests: no cluster. */
  CLUSTER_CHECKS: z.stringbool().default(true),
  /** ArgoCD API, to refresh a tenant's Application after a GitOps commit. Empty: no refresh. */
  ARGOCD_URL: z.preprocess((v) => (v === '' ? undefined : v), z.url().optional()),
  /** Token of the khoster-worker role of the khoster-tenants project (get only). */
  ARGOCD_TOKEN: z.string().optional(),
  /** OTLP over HTTP (Alloy, port 4318). Empty: no traces. Read by tracing.ts before Nest. */
  OTEL_EXPORTER_OTLP_ENDPOINT: z.preprocess((v) => (v === '' ? undefined : v), z.url().optional()),
  /** Loki of the homelab (site logs). Empty: logs are unavailable (dev, tests). */
  LOKI_URL: z.preprocess((v) => (v === '' ? undefined : v), z.url().optional()),
  /** Prometheus of the homelab (activity of the sites). Empty: activity is unavailable. */
  PROMETHEUS_URL: z.preprocess((v) => (v === '' ? undefined : v), z.url().optional()),
  /** Secret variables of the apps (ADR 0016). Empty: secrets are unavailable (dev, tests). */
  INFISICAL_URL: z.preprocess((v) => (v === '' ? undefined : v), z.url().optional()),
  /** Identity of the API on the khoster-tenants project (write). */
  INFISICAL_CLIENT_ID: z.string().optional(),
  INFISICAL_CLIENT_SECRET: z.string().optional(),
  INFISICAL_PROJECT_ID: z.string().optional(),
  INFISICAL_ENVIRONMENT: z.string().default('prod'),
});

export type Config = z.infer<typeof envSchema>;

export const CONFIG = Symbol('CONFIG');

export function loadConfig(env: Record<string, string | undefined>): Config {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const lines = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment:\n${lines.join('\n')}`);
  }
  return result.data;
}

/** Entry points call this before booting Nest, so a bad environment fails with a readable message. */
export function assertConfig(): void {
  try {
    loadConfig(process.env);
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
}

@Global()
@Module({
  providers: [{ provide: CONFIG, useFactory: () => loadConfig(process.env) }],
  exports: [CONFIG],
})
export class ConfigModule {}
