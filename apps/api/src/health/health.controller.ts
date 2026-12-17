import type { HealthResponse } from '@khoster/contracts';
import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/decorators';

@Controller('health')
export class HealthController {
  @Public() // kubelet probes
  @Get()
  check(): HealthResponse {
    return { status: 'ok' };
  }
}
