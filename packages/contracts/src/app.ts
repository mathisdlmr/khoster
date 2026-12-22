import { z } from 'zod';
import { releaseSchema, releaseStatusSchema } from './release';

// User-facing messages are in French: the web forms show them as is.

/** Per user, from the PRD. */
export const MAX_APPS_PER_USER = 4;

export const PLATFORM_DOMAIN = 'mdlmr.fr';

/**
 * App slugs that would make a confusing or misleading hostname (`<app>-<user>.mdlmr.fr`). The
 * hosts of the cluster's Ingresses are checked on top of this list by the API.
 */
export const RESERVED_APP_SLUGS = ['admin', 'api', 'auth', 'khoster', 'login', 'mail', 'www'];

export const appTypeSchema = z.enum(['STATIC', 'REACT', 'NEXTJS']);
export type AppType = z.infer<typeof appTypeSchema>;

/** Immutable: part of the hostname, the Git path and the image name. Dashes allowed (the user slug has none). */
export const appSlugSchema = z
  .string()
  .regex(
    /^[a-z][a-z0-9-]{0,28}[a-z0-9]$/,
    'Lettres minuscules, chiffres et tirets, en commençant par une lettre, 2 à 30 caractères',
  )
  .refine((slug) => !slug.includes('--'), 'Pas deux tirets de suite')
  .refine((slug) => !RESERVED_APP_SLUGS.includes(slug), 'Ce nom est réservé');

export const appNameSchema = z.string().trim().min(1, 'Nom requis').max(60);

/** React build output, relative to the project root. Null: `dist`, or `build` with react-scripts. */
export const outputDirSchema = z
  .string()
  .regex(/^[A-Za-z0-9_.-]+(\/[A-Za-z0-9_.-]+)*$/, 'Chemin relatif, par exemple dist')
  .refine((dir) => !dir.split('/').some((part) => part === '..' || part === '.'), 'Chemin invalide')
  .max(100);

export const envKeySchema = z
  .string()
  .regex(/^[A-Z_][A-Z0-9_]*$/, 'Majuscules, chiffres et _, sans commencer par un chiffre')
  .max(100);

/** Build variables: plain text, they end up in the public bundle. */
export const buildEnvSchema = z
  .record(envKeySchema, z.string().max(4096))
  .refine((env) => Object.keys(env).length <= 50, '50 variables au plus');
export type BuildEnv = z.infer<typeof buildEnvSchema>;

/** Set by the Next.js image: replacing them breaks the container (HOME is its only writable dir). */
export const RESERVED_RUNTIME_KEYS = ['HOME', 'NODE_ENV', 'PATH'];

/** Runtime variables, Next.js only: plain text in the App CR (secrets come in M6, ADR 0009). */
export const runtimeEnvSchema = z
  .record(envKeySchema, z.string().max(4096))
  .refine((env) => Object.keys(env).length <= 50, '50 variables au plus')
  .refine(
    (env) => !Object.keys(env).some((key) => RESERVED_RUNTIME_KEYS.includes(key)),
    `Noms réservés par la plateforme : ${RESERVED_RUNTIME_KEYS.join(', ')}`,
  );
export type RuntimeEnv = z.infer<typeof runtimeEnvSchema>;

/** Name of a secret variable (Next.js only): same rules as a runtime variable. */
export const secretKeySchema = envKeySchema.refine((key) => !RESERVED_RUNTIME_KEYS.includes(key), {
  message: `Noms réservés par la plateforme : ${RESERVED_RUNTIME_KEYS.join(', ')}`,
});

/** PUT /api/apps/:id/secrets/:key. The value goes to Infisical, never back to the browser. */
export const putSecretRequestSchema = z.object({
  value: z.string().min(1, 'La valeur est vide.').max(4096),
});
export type PutSecretRequest = z.infer<typeof putSecretRequestSchema>;

/** PUT /api/apps/:id/variables/:key: a runtime variable, applied to the running site at once. */
export const putVariableRequestSchema = z.object({ value: z.string().max(4096) });
export type PutVariableRequest = z.infer<typeof putVariableRequestSchema>;

export const createAppRequestSchema = z
  .object({
    name: appNameSchema,
    slug: appSlugSchema,
    type: appTypeSchema,
    outputDir: outputDirSchema.nullish(),
    buildEnv: buildEnvSchema.default({}),
    runtimeEnv: runtimeEnvSchema.default({}),
  })
  .refine((app) => app.type === 'REACT' || app.outputDir == null, {
    path: ['outputDir'],
    message: 'Réservé aux apps React',
  })
  .refine((app) => app.type === 'NEXTJS' || Object.keys(app.runtimeEnv).length === 0, {
    path: ['runtimeEnv'],
    message: 'Réservé aux apps Next.js : un site statique ou React n’a pas de serveur',
  });
export type CreateAppRequest = z.infer<typeof createAppRequestSchema>;

/**
 * Slug and type are immutable. The API rejects outputDir outside React apps and runtimeEnv outside
 * Next.js apps. Variables are replaced as a whole; they apply from the next release.
 */
export const updateAppRequestSchema = z.object({
  name: appNameSchema.optional(),
  outputDir: outputDirSchema.nullish(),
  buildEnv: buildEnvSchema.optional(),
  runtimeEnv: runtimeEnvSchema.optional(),
});
export type UpdateAppRequest = z.infer<typeof updateAppRequestSchema>;

export const appSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  type: appTypeSchema,
  hostname: z.string(),
  url: z.string(),
  outputDir: z.string().nullable(),
  buildEnv: z.record(z.string(), z.string()),
  runtimeEnv: z.record(z.string(), z.string()),
  /** Names of the secret variables; their values are never returned. */
  secretKeys: z.array(z.string()),
  owner: z.object({ id: z.uuid(), slug: z.string() }),
  currentReleaseId: z.uuid().nullable(),
  /** The most recent release, whatever its status (app card, app page). */
  latestRelease: z
    .object({
      id: z.uuid(),
      number: z.number().int(),
      status: releaseStatusSchema,
      updatedAt: z.string(),
    })
    .nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type App = z.infer<typeof appSchema>;

/** A release waiting for the admin, with its app (approval queue). */
export const pendingReleaseSchema = releaseSchema.extend({ app: appSchema });
export type PendingRelease = z.infer<typeof pendingReleaseSchema>;

export const appHostname = (appSlug: string, userSlug: string) =>
  `${appSlug}-${userSlug}.${PLATFORM_DOMAIN}`;

/** GET /api/apps/:id/logs: the most recent lines first, over a fixed window. */
export const LOG_WINDOWS = ['15m', '1h', '6h', '24h'] as const;
export const appLogsQuerySchema = z.object({
  since: z.enum(LOG_WINDOWS).default('1h'),
  limit: z.coerce.number().int().min(1).max(1000).default(200),
  /** Drops the kubelet's health checks (user agent kube-probe/<version>), hidden by default. */
  probes: z.enum(['hide', 'show']).default('hide'),
});
export type AppLogsQuery = z.infer<typeof appLogsQuerySchema>;

export const logLineSchema = z.object({
  at: z.string(),
  pod: z.string(),
  line: z.string(),
});
export type LogLine = z.infer<typeof logLineSchema>;

/** GET /api/apps/:id/activity: CPU, memory and traffic of the site, read in Prometheus. */
export const ACTIVITY_WINDOWS = ['1h', '6h', '24h', '7d'] as const;
export const appActivityQuerySchema = z.object({
  since: z.enum(ACTIVITY_WINDOWS).default('24h'),
});
export type AppActivityQuery = z.infer<typeof appActivityQuerySchema>;

/** One point: time in ms since the epoch, value. */
const pointsSchema = z.array(z.tuple([z.number(), z.number()]));
export const appActivitySchema = z.object({
  /** CPU used by all the pods of the app, in cores. */
  cpu: pointsSchema,
  /** Working set memory of all the pods, in bytes. */
  memory: pointsSchema,
  /** Requests per second served by the site, and those answered 5xx. */
  requests: pointsSchema,
  errors: pointsSchema,
});
export type AppActivity = z.infer<typeof appActivitySchema>;
