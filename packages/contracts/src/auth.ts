import { z } from 'zod';

/** New passwords. The upper bound caps argon2 work on hostile input. */
export const passwordSchema = z
  .string()
  .min(12, '12 caractères minimum')
  .max(256, '256 caractères maximum');

export const loginRequestSchema = z.object({
  email: z.email(),
  password: z.string().min(1).max(256),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const roleSchema = z.enum(['ADMIN', 'USER']);
export type Role = z.infer<typeof roleSchema>;

export const sessionUserSchema = z.object({
  id: z.uuid(),
  email: z.email(),
  displayName: z.string(),
  slug: z.string(),
  role: roleSchema,
});
export type SessionUser = z.infer<typeof sessionUserSchema>;

/** Returned by login and refresh. The refresh token travels only in its HttpOnly cookie. */
export const authResponseSchema = z.object({
  accessToken: z.string(),
  user: sessionUserSchema,
});
export type AuthResponse = z.infer<typeof authResponseSchema>;

export const forgotPasswordRequestSchema = z.object({ email: z.email() });
export type ForgotPasswordRequest = z.infer<typeof forgotPasswordRequestSchema>;

export const resetPasswordRequestSchema = z.object({
  token: z.string().min(1).max(100),
  password: passwordSchema,
});
export type ResetPasswordRequest = z.infer<typeof resetPasswordRequestSchema>;

/** GET /api/auth/sessions: one entry per signed-in device (refresh token family). */
export const activeSessionSchema = z.object({
  id: z.uuid(),
  userAgent: z.string().nullable(),
  signedInAt: z.string(),
  lastActiveAt: z.string(),
  /** The session of the browser asking. */
  current: z.boolean(),
});
export type ActiveSession = z.infer<typeof activeSessionSchema>;
