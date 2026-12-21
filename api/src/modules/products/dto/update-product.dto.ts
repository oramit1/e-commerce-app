import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  PRODUCT_DESCRIPTION_MAX_LENGTH,
  PRODUCT_MAX_PRICE_CENTS,
  PRODUCT_NAME_MAX_LENGTH,
} from '../products.constants.js';
import { trimString } from './transforms.js';

const isPresent = (_dto: object, value: unknown): boolean =>
  value !== undefined;

/**
 * No `stock` field on purpose: with forbidNonWhitelisted, sending it is a 400 (M3).
 * Only `description` may be null (to clear it); the other fields reject null.
 */
export class UpdateProductDto {
  @ValidateIf(isPresent)
  @Transform(trimString)
  @IsString()
  @Length(1, PRODUCT_NAME_MAX_LENGTH)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(PRODUCT_DESCRIPTION_MAX_LENGTH)
  description?: string | null;

  @ValidateIf(isPresent)
  @IsInt()
  @Min(0)
  @Max(PRODUCT_MAX_PRICE_CENTS)
  priceCents?: number;

  @ValidateIf(isPresent)
  @IsBoolean()
  isActive?: boolean;
}
