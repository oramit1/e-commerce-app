import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';
import { MAX_PAGE_LIMIT } from '../../../common/pagination/cursor-page.js';

export class ListOrdersQuery {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_LIMIT)
  limit?: number;

  @IsOptional()
  @IsString()
  cursor?: string;

  /** Admin-only filter. For customers it is ignored: they always get their own orders (A3). */
  @IsOptional()
  @IsUUID()
  userId?: string;
}
