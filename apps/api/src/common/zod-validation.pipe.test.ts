import { BadRequestException } from '@nestjs/common';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { ZodValidationPipe } from './zod-validation.pipe';

const pipe = new ZodValidationPipe(
  z.object({ email: z.email(), profile: z.object({ name: z.string().min(1) }) }),
);

it('returns the parsed value and strips unknown keys', () => {
  expect(pipe.transform({ email: 'a@b.fr', profile: { name: 'Alice' }, role: 'ADMIN' })).toEqual({
    email: 'a@b.fr',
    profile: { name: 'Alice' },
  });
});

it('throws VALIDATION_FAILED with one issue per invalid field', () => {
  try {
    pipe.transform({ email: 'nope', profile: { name: '' } });
    expect.unreachable();
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestException);
    const response = (error as BadRequestException).getResponse() as Record<string, unknown>;
    expect(response.code).toBe('VALIDATION_FAILED');
    expect(response.details).toEqual([
      { path: 'email', message: expect.any(String) },
      { path: 'profile.name', message: expect.any(String) },
    ]);
  }
});
