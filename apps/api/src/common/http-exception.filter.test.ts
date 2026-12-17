import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { toErrorResponse } from './http-exception.filter';

describe('toErrorResponse', () => {
  it('derives the code from the status of a plain Nest exception', () => {
    expect(toErrorResponse(new NotFoundException('App not found'))).toEqual({
      status: 404,
      body: { error: { code: 'NOT_FOUND', message: 'App not found' } },
    });
  });

  it('keeps an explicit code and details', () => {
    const exception = new BadRequestException({
      code: 'VALIDATION_FAILED',
      message: 'Invalid request',
      details: [{ path: 'email', message: 'Invalid email' }],
    });
    expect(toErrorResponse(exception)).toEqual({
      status: 400,
      body: {
        error: {
          code: 'VALIDATION_FAILED',
          message: 'Invalid request',
          details: [{ path: 'email', message: 'Invalid email' }],
        },
      },
    });
  });

  it('uses the default message when none is given', () => {
    expect(toErrorResponse(new ForbiddenException()).body.error).toEqual({
      code: 'FORBIDDEN',
      message: 'Forbidden',
    });
  });

  it('hides internals of unknown errors and 5xx exceptions', () => {
    const hidden = { error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } };
    expect(toErrorResponse(new Error('db password is hunter2'))).toEqual({
      status: 500,
      body: hidden,
    });
    expect(toErrorResponse(new ServiceUnavailableException('redis down'))).toEqual({
      status: 503,
      body: hidden,
    });
  });
});
