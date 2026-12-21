import { IsInt, Max, Min, NotEquals } from 'class-validator';
import { STOCK_ADJUSTMENT_MAX_ABS_DELTA } from '../products.constants.js';

/** Relative change only (+20 / -3); stock is never set to an absolute value. */
export class StockAdjustmentDto {
  @IsInt()
  @NotEquals(0)
  @Min(-STOCK_ADJUSTMENT_MAX_ABS_DELTA)
  @Max(STOCK_ADJUSTMENT_MAX_ABS_DELTA)
  delta!: number;
}
