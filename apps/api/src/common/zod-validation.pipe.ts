import { BadRequestException, type PipeTransform } from '@nestjs/common';
import type { ValidationIssue } from '@khoster/contracts';
import type { z } from 'zod';

/** Usage: `@Body(new ZodValidationPipe(loginRequestSchema)) body: LoginRequest`. */
export class ZodValidationPipe<T extends z.ZodType> implements PipeTransform<unknown, z.output<T>> {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.output<T> {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    const details: ValidationIssue[] = result.error.issues.map((issue) => ({
      path: issue.path.map(String).join('.'),
      message: issue.message,
    }));
    throw new BadRequestException({
      code: 'VALIDATION_FAILED',
      message: 'Invalid request',
      details,
    });
  }
}
