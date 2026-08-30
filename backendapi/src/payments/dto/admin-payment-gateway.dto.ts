import {
  IsEnum,
  IsString,
  IsBoolean,
  IsOptional,
  IsObject,
  MinLength,
  MaxLength,
} from 'class-validator';
import { PaymentGatewayType } from '../../common/enums/payment-gateway-type.enum';

/**
 * Create/Update DTO for payment gateway configuration.
 *
 * These MUST be decorated classes. Nest's global ValidationPipe silently skips
 * validation when the handler parameter is a TypeScript interface — at runtime
 * the metatype is plain `Object`, so `whitelist`/`forbidNonWhitelisted` never
 * applied and any arbitrary JSON was accepted and stored as gateway
 * credentials. Classes keep the security boundary at the edge.
 */
export class CreateGatewayDto {
  @IsEnum(PaymentGatewayType)
  type: PaymentGatewayType;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  displayName: string;

  /**
   * Plaintext credentials, encrypted at rest before persistence.
   * Keys/values are constrained but not enumerated here: each gateway expects a
   * different set (Razorpay key_id/key_secret, Stripe secret_key/webhook_secret).
   */
  @IsObject()
  credentials: Record<string, string>;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

export class UpdateGatewayDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  displayName?: string;

  @IsOptional()
  @IsObject()
  credentials?: Record<string, string>;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}
