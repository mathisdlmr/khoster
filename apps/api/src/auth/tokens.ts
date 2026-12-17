import { createHash, randomBytes } from 'node:crypto';

/** 32 random bytes, URL-safe. Used for refresh, invitation and reset tokens. */
export const randomToken = () => randomBytes(32).toString('base64url');

/** Only hashes are stored: a database leak does not leak usable tokens. */
export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
