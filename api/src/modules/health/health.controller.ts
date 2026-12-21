import { Controller, Get } from '@nestjs/common';

export interface HealthResponse {
  status: 'ok';
}

// Becomes @Public() once the global JwtAuthGuard lands in F1.
@Controller('health')
export class HealthController {
  @Get()
  check(): HealthResponse {
    return { status: 'ok' };
  }
}
