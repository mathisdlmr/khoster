import { z } from 'zod';

/** What one app requests (spec 02: a single size in v1). The quota is checked against it. */
export const APP_SIZE = { cpuMillis: 50, memoryMi: 128, memoryLimitMi: 256 } as const;

/** The quota of the operator's defaults: 4 apps. */
export const DEFAULT_QUOTA = {
  maxApps: 4,
  requestsCpuMillis: 250,
  requestsMemoryMi: 640,
  limitsMemoryMi: 1280,
} as const;

/**
 * The quota of a user. Pods are not set: apps + 1 (a pod of headroom for rolling updates). CPU and
 * memory must hold every app plus that headroom, or a rollout would never get its pod.
 */
export const quotaSchema = z
  .object({
    maxApps: z.number().int().min(1).max(20),
    requestsCpuMillis: z.number().int().min(50).max(8000),
    requestsMemoryMi: z.number().int().min(128).max(32_768),
    limitsMemoryMi: z.number().int().min(256).max(65_536),
  })
  .superRefine((q, ctx) => {
    const pods = q.maxApps + 1;
    const need = (
      path: 'requestsCpuMillis' | 'requestsMemoryMi' | 'limitsMemoryMi',
      min: number,
      unit: string,
    ) => {
      if (q[path] < min) {
        ctx.addIssue({
          code: 'custom',
          path: [path],
          message: `${q.maxApps} apps demandent au moins ${min} ${unit} (une app de plus pour les mises à jour).`,
        });
      }
    };
    need('requestsCpuMillis', pods * APP_SIZE.cpuMillis, 'mCPU');
    need('requestsMemoryMi', pods * APP_SIZE.memoryMi, 'Mio');
    need('limitsMemoryMi', pods * APP_SIZE.memoryLimitMi, 'Mio');
  });
export type Quota = z.infer<typeof quotaSchema>;

/** Average use of one app over the last 24 hours, null when Prometheus has nothing. */
export const appUsageSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  cpuMillis: z.number().nullable(),
  memoryMi: z.number().nullable(),
});
export type AppUsage = z.infer<typeof appUsageSchema>;

/** GET /api/quota (own) and GET /api/users/:id/quota (admin). */
export const quotaUsageSchema = z.object({
  quota: quotaSchema,
  apps: z.number().int(),
  /** Requests of the tenant namespace right now (ResourceQuota), null when Prometheus is off. */
  used: z
    .object({
      requestsCpuMillis: z.number(),
      requestsMemoryMi: z.number(),
      limitsMemoryMi: z.number(),
    })
    .nullable(),
  usage: z.array(appUsageSchema).nullable(),
});
export type QuotaUsage = z.infer<typeof quotaUsageSchema>;
