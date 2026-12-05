import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

@Injectable()
export class ThrottlerBehindProxyGuard extends ThrottlerGuard {
  // eslint-disable-next-line @typescript-eslint/require-await
  protected async getTracker(req: Record<string, unknown>): Promise<string> {
    const headers = req['headers'] as Record<string, unknown> | undefined;
    const forwarded = headers?.['x-forwarded-for'];

    // The ALB appends the address it actually saw to any client-supplied
    // X-Forwarded-For value, so the RIGHT-most entry is the only trustworthy
    // one. Taking the left-most entry (as this guard used to) let a client
    // choose its own rate-limit bucket by spoofing the header, which defeats
    // OTP brute-force protection entirely.
    let parts: string[] = [];
    if (Array.isArray(forwarded)) {
      parts = forwarded.map((value: unknown) => String(value));
    } else if (typeof forwarded === 'string') {
      parts = forwarded.split(',');
    }
    const forwardedIp = parts[parts.length - 1]?.trim();
    if (forwardedIp) return forwardedIp;

    const ip = req['ip'];
    if (typeof ip === 'string' && ip) return ip;

    const socket = req['socket'] as { remoteAddress?: unknown } | undefined;
    return typeof socket?.remoteAddress === 'string'
      ? socket.remoteAddress
      : 'unknown';
  }
}
