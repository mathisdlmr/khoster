import { z } from 'zod';
import { passwordSchema } from './auth';
import { slugSchema } from './user';

export const createInvitationRequestSchema = z.object({ email: z.email() });
export type CreateInvitationRequest = z.infer<typeof createInvitationRequestSchema>;

/** Pending invitation, as listed to the admin. Dates are ISO 8601. */
export const invitationSchema = z.object({
  id: z.uuid(),
  email: z.email(),
  expiresAt: z.string(),
  createdAt: z.string(),
});
export type Invitation = z.infer<typeof invitationSchema>;

/** Token in the body, not the URL: URLs end up in access logs. */
export const invitationTokenRequestSchema = z.object({ token: z.string().min(1).max(100) });
export type InvitationTokenRequest = z.infer<typeof invitationTokenRequestSchema>;

export const invitationDetailsSchema = z.object({ email: z.email(), suggestedSlug: z.string() });
export type InvitationDetails = z.infer<typeof invitationDetailsSchema>;

export const registerRequestSchema = z.object({
  token: z.string().min(1).max(100),
  displayName: z.string().trim().min(1).max(80),
  slug: slugSchema,
  password: passwordSchema,
});
export type RegisterRequest = z.infer<typeof registerRequestSchema>;
