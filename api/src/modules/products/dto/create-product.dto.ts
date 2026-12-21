import { Transform } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  PRODUCT_DESCRIPTION_MAX_LENGTH,
  PRODUCT_MAX_PRICE_CENTS,
  PRODUCT_MAX_STOCK,
  PRODUCT_NAME_MAX_LENGTH,
} from '../products.constants.js';
import { trimString } from './transforms.js';

export class CreateProductDto {
  @Transform(trimString)
  @IsString()
  @Length(1, PRODUCT_NAME_MAX_LENGTH)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(PRODUCT_DESCRIPTION_MAX_LENGTH)
  description?: string | null;

  @IsInt()
  @Min(0)
  @Max(PRODUCT_MAX_PRICE_CENTS)
  priceCents!: number;

  /** Initial stock only. Afterwards stock changes exclusively through stock-adjustments. */
  @IsInt()
  @Min(0)
  @Max(PRODUCT_MAX_STOCK)
  stock!: number;
}
