import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { ErrorResponse } from '@khoster/contracts';

interface JsonResponse {
  status(code: number): { json(body: unknown): void };
}

/** Maps any thrown value to `{ error: { code, message, details? } }`. Never leaks 5xx internals. */
export function toErrorResponse(exception: unknown): { status: number; body: ErrorResponse } {
  if (!(exception instanceof HttpException) || exception.getStatus() >= 500) {
    const status =
      exception instanceof HttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
    return {
      status,
      body: { error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } },
    };
  }

  const status = exception.getStatus();
  const response = exception.getResponse();
  const fields = typeof response === 'object' ? (response as Record<string, unknown>) : {};
  const code = typeof fields.code === 'string' ? fields.code : (HttpStatus[status] ?? 'ERROR');
  const message = typeof fields.message === 'string' ? fields.message : exception.message;
  const body: ErrorResponse = { error: { code, message } };
  if (fields.details !== undefined) body.error.details = fields.details;
  return { status, body };
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const { status, body } = toErrorResponse(exception);
    if (status >= 500) this.logger.error(exception);
    // Rejected requests too (validation, auth, conflicts): the request log only has the status.
    else this.logger.warn({ status, code: body.error.code }, body.error.message);
    host.switchToHttp().getResponse<JsonResponse>().status(status).json(body);
  }
}
