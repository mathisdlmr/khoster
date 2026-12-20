import { Controller, Headers, HttpCode, Post, type RawBodyRequest, Req } from '@nestjs/common';
import type { Request } from 'express';
import { Public } from '../auth/decorators';
import { WebhooksService } from './webhooks.service';

@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly webhooks: WebhooksService) {}

  /** GitHub App events. Authenticated by X-Hub-Signature-256 over the raw body (rawBody: true). */
  @Public()
  @Post('github')
  @HttpCode(204)
  github(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-github-delivery') id: string | undefined,
    @Headers('x-github-event') event: string | undefined,
    @Headers('x-hub-signature-256') signature: string | undefined,
  ): Promise<void> {
    return this.webhooks.handle({ id, event, signature, body: req.rawBody, payload: req.body });
  }
}
