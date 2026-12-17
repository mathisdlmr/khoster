import { z } from 'zod';

// Names that would be confusing or collide with platform namespaces (tenant-<slug>) and paths.
export const RESERVED_SLUGS = ['admin', 'api', 'khoster', 'root', 'system', 'www', 'mail'];

/** Immutable: used in namespaces, URLs (`<app>-<slug>`), Git paths and image names. No dash. */
export const slugSchema = z
  .string()
  .regex(
    /^[a-z][a-z0-9]{1,19}$/,
    'Lowercase letters and digits, starting with a letter, 2 to 20 characters',
  )
  .refine((slug) => !RESERVED_SLUGS.includes(slug), 'This name is reserved');

/** A user as listed to the admin. */
export const adminUserSchema = z.object({
  id: z.uuid(),
  email: z.email(),
  displayName: z.string(),
  slug: z.string(),
  role: z.enum(['ADMIN', 'USER']),
  status: z.enum(['ACTIVE', 'DISABLED']),
  createdAt: z.string(),
});
export type AdminUser = z.infer<typeof adminUserSchema>;
