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
    const fields = { status, code: body.error.code };
    if (status >= 500) this.logger.error(exception);
    // 401 and 404 are routine (expired access token before a silent refresh, scanners): info,
    // so that warn keeps meaning "worth a look" (403, 409, 429, validation...).
    else if (status === 401 || status === 404) this.logger.log(fields, body.error.message);
    else this.logger.warn(fields, body.error.message);
    host.switchToHttp().getResponse<JsonResponse>().status(status).json(body);
  }
}
