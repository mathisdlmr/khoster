import { z } from 'zod';

/** Domains of the audit actions (`<domain>.<verb>`), for the filter of the admin page. */
export const AUDIT_DOMAINS = ['auth', 'user', 'invitation', 'app', 'release'] as const;

/** GET /api/audit: newest first, 50 per page, `cursor` = the last id of the previous page. */
export const auditQuerySchema = z.object({
  cursor: z.uuid().optional(),
  domain: z.enum(AUDIT_DOMAINS).optional(),
  actorId: z.uuid().optional(),
});
export type AuditQuery = z.infer<typeof auditQuerySchema>;

export const auditEntrySchema = z.object({
  id: z.uuid(),
  action: z.string(),
  /** Null for system actions and deleted accounts. */
  actor: z.object({ id: z.uuid(), slug: z.string(), displayName: z.string() }).nullable(),
  targetType: z.string().nullable(),
  targetId: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()),
  ip: z.string().nullable(),
  createdAt: z.string(),
});
export type AuditEntry = z.infer<typeof auditEntrySchema>;

export const auditPageSchema = z.object({
  items: z.array(auditEntrySchema),
  nextCursor: z.uuid().nullable(),
});
export type AuditPage = z.infer<typeof auditPageSchema>;
