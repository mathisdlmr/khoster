import { z } from 'zod';

/** Upload limits (docs/specs/03-build-pipeline.md). */
export const UPLOAD_LIMITS = {
  /** Cloudflare caps requests at 100 MB on the free plan. */
  zipBytes: 50 * 1024 * 1024,
  /** Zip bomb protection. */
  unzippedBytes: 200 * 1024 * 1024,
  files: 10_000,
  /** Practical limit of the Git Data API. */
  fileBytes: 20 * 1024 * 1024,
};

export const releaseStatusSchema = z.enum([
  'UPLOADED',
  'VALIDATING',
  'BUILDING',
  'AWAITING_APPROVAL',
  'APPROVED',
  'DEPLOYING',
  'LIVE',
  'SUPERSEDED',
  'INVALID',
  'BUILD_FAILED',
  'REJECTED',
  'CANCELLED',
  'DEPLOY_FAILED',
]);
export type ReleaseStatus = z.infer<typeof releaseStatusSchema>;

export const TERMINAL_RELEASE_STATUSES: readonly ReleaseStatus[] = [
  'INVALID',
  'BUILD_FAILED',
  'REJECTED',
  'CANCELLED',
  'DEPLOY_FAILED',
  'SUPERSEDED',
];

/** The user can cancel a release until it is approved. */
export const CANCELLABLE_RELEASE_STATUSES: readonly ReleaseStatus[] = [
  'UPLOADED',
  'VALIDATING',
  'BUILDING',
  'AWAITING_APPROVAL',
];

/** A file or folder removed from the zip during validation (node_modules/, .env...). */
export const removedFileSchema = z.object({ path: z.string(), files: z.number().int() });
export type RemovedFile = z.infer<typeof removedFileSchema>;

export const releaseEventSchema = z.object({
  id: z.uuid(),
  fromStatus: releaseStatusSchema.nullable(),
  toStatus: releaseStatusSchema,
  message: z.string().nullable(),
  createdAt: z.string(),
});
export type ReleaseEvent = z.infer<typeof releaseEventSchema>;

export const releaseSchema = z.object({
  id: z.uuid(),
  appId: z.uuid(),
  number: z.number().int(),
  status: releaseStatusSchema,
  archiveSize: z.number().int(),
  removedFiles: z.array(removedFileSchema),
  prUrl: z.string().nullable(),
  buildRunUrl: z.string().nullable(),
  imageRef: z.string().nullable(),
  imageDigest: z.string().nullable(),
  /** User-facing reason of INVALID or BUILD_FAILED, in French. */
  failureReason: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Release = z.infer<typeof releaseSchema>;

export const releaseDetailsSchema = releaseSchema.extend({ events: z.array(releaseEventSchema) });
export type ReleaseDetails = z.infer<typeof releaseDetailsSchema>;
