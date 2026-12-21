import type { DataSource } from 'typeorm';
import {
  NotFoundError,
  StockBelowZeroError,
} from '../../common/errors/app-error.js';
import { ProductsService } from './products.service.js';

const PRODUCT_ID = '3f1c2a6e-9b4d-4c1e-8f2a-1b2c3d4e5f60';

function serviceWithResults(...results: unknown[][]) {
  const query = vi.fn();
  for (const records of results) {
    query.mockResolvedValueOnce({ records });
  }
  const runner = { query, release: vi.fn().mockResolvedValue(undefined) };
  const dataSource = {
    createQueryRunner: () => runner,
  } as unknown as DataSource;
  return { service: new ProductsService(dataSource), query };
}

describe('ProductsService.adjustStock', () => {
  const row = {
    id: PRODUCT_ID,
    name: 'Keyboard',
    description: null,
    price_cents: 100,
    stock: 7,
    is_active: true,
    created_at: new Date(),
    updated_at: new Date(),
  };

  it('returns the updated product from the single conditional UPDATE', async () => {
    const { service, query } = serviceWithResults([row]);

    await expect(service.adjustStock(PRODUCT_ID, 2)).resolves.toMatchObject({
      stock: 7,
    });
    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toMatch(
      /UPDATE products\s+SET stock = stock \+ \$2[\s\S]*WHERE id = \$1 AND stock \+ \$2 >= 0/,
    );
    expect(params).toEqual([PRODUCT_ID, 2]);
  });

  it('throws NotFoundError when the update matched nothing and the product does not exist', async () => {
    const { service } = serviceWithResults([], []);
    await expect(service.adjustStock(PRODUCT_ID, -1)).rejects.toThrow(
      NotFoundError,
    );
  });

  it('throws StockBelowZeroError with details when the product exists but stock is too low', async () => {
    const { service } = serviceWithResults([], [{ stock: 3 }]);
    const error: unknown = await service
      .adjustStock(PRODUCT_ID, -5)
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(StockBelowZeroError);
    expect((error as StockBelowZeroError).details).toEqual({
      productId: PRODUCT_ID,
      currentStock: 3,
      delta: -5,
    });
  });
});
