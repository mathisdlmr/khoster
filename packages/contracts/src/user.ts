import { z } from 'zod';

// User-facing messages are in French: the web forms show them as is.
// Names that would be confusing or collide with platform namespaces (tenant-<slug>) and paths.
// netchecka and netcheckb are the tenants of the network isolation check (deploy/netcheck).
export const RESERVED_SLUGS = [
  'admin',
  'api',
  'khoster',
  'root',
  'system',
  'www',
  'mail',
  'netchecka',
  'netcheckb',
];

/** Immutable: used in namespaces, URLs (`<app>-<slug>`), Git paths and image names. No dash. */
export const slugSchema = z
  .string()
  .regex(
    /^[a-z][a-z0-9]{1,19}$/,
    'Lettres minuscules et chiffres, en commençant par une lettre, 2 à 20 caractères',
  )
  .refine((slug) => !RESERVED_SLUGS.includes(slug), 'Ce nom est réservé');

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
