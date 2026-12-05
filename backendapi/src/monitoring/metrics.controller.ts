import {
  Controller,
  Get,
  Header,
  Headers,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, timingSafeEqual } from 'crypto';
import type { Response } from 'express';
import { MetricsService } from './metrics.service';

@Controller('metrics')
export class MetricsController {
  constructor(private readonly metricsService: MetricsService) {}

  @Get()
  @Header('Content-Type', 'text/plain')
  async getMetrics(
    @Res() res: Response,
    @Headers('authorization') authorization?: string,
    @Headers('x-metrics-token') headerToken?: string,
  ) {
    this.assertAuthorized(authorization, headerToken);

    const metrics = await this.metricsService.getMetrics();
    const contentType = this.metricsService.getContentType();
    res.setHeader('Content-Type', contentType);
    res.send(metrics);
  }

  /**
   * Prometheus scrapes are machine-to-machine, so a bearer token is used rather
   * than an end-user JWT. In production the endpoint refuses to serve unless
   * METRICS_TOKEN is configured, so metrics are never exposed anonymously.
   */
  private assertAuthorized(authorization?: string, headerToken?: string): void {
    const expected = process.env.METRICS_TOKEN;

    if (!expected) {
      if (process.env.NODE_ENV === 'production') {
        throw new UnauthorizedException(
          'Metrics endpoint is disabled: set METRICS_TOKEN to enable scraping.',
        );
      }
      return;
    }

    const provided =
      headerToken ||
      (authorization?.toLowerCase().startsWith('bearer ')
        ? authorization.slice(7).trim()
        : undefined);

    if (!provided || !this.safeEqual(provided, expected)) {
      throw new UnauthorizedException('Invalid metrics token');
    }
  }

  /** Constant-time comparison that does not leak the token length. */
  private safeEqual(a: string, b: string): boolean {
    const digestA = createHash('sha256').update(a).digest();
    const digestB = createHash('sha256').update(b).digest();
    return timingSafeEqual(digestA, digestB);
  }
}
