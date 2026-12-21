import type { DataSource } from 'typeorm';
import { UserRole } from '../users/entities/user-role.enum.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import {
  InsufficientStockError,
  ProductNotFoundError,
  ProductUnavailableError,
  ValidationError,
} from '../../common/errors/app-error.js';
import { OrdersService } from './orders.service.js';

const PRODUCT_ID = '11111111-1111-4111-8111-111111111111';
const customer: AuthUser = {
  id: 'user-1',
  email: 'c@x.com',
  role: UserRole.CUSTOMER,
};

/**
 * The transaction's runner answers the reserve UPDATEs; a separate pooled runner answers the
 * product-state read made after the rollback.
 */
function serviceWith(reserveRecords: unknown[][], productState: unknown[]) {
  const txQuery = vi.fn();
  for (const records of reserveRecords) {
    txQuery.mockResolvedValueOnce({ records });
  }
  const stateQuery = vi.fn().mockResolvedValue({ records: productState });
  const dataSource = {
    transaction: (work: (manager: unknown) => Promise<unknown>) =>
      work({ queryRunner: { query: txQuery } }),
    createQueryRunner: () => ({
      query: stateQuery,
      release: vi.fn().mockResolvedValue(undefined),
    }),
  } as unknown as DataSource;
  return { service: new OrdersService(dataSource), txQuery, stateQuery };
}

const order = (quantity: number) => ({
  items: [{ productId: PRODUCT_ID, quantity }],
});

describe('OrdersService error selection after a failed reservation', () => {
  it('returns PRODUCT_NOT_FOUND when the product does not exist', async () => {
    const { service } = serviceWith([[]], []);
    await expect(service.placeOrder(customer, order(1))).rejects.toThrow(
      ProductNotFoundError,
    );
  });

  it('returns PRODUCT_UNAVAILABLE when the product is inactive', async () => {
    const { service } = serviceWith([[]], [{ is_active: false, stock: 10 }]);
    await expect(service.placeOrder(customer, order(1))).rejects.toThrow(
      ProductUnavailableError,
    );
  });

  it('returns INSUFFICIENT_STOCK with requested and available otherwise', async () => {
    const { service } = serviceWith([[]], [{ is_active: true, stock: 2 }]);
    const error: unknown = await service
      .placeOrder(customer, order(5))
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(InsufficientStockError);
    expect((error as InsufficientStockError).details).toEqual({
      productId: PRODUCT_ID,
      requested: 5,
      available: 2,
    });
  });

  it('rejects a total above the Postgres INTEGER max before inserting anything', async () => {
    // One line maxes out at 100 x 10,000,000 = 1e9; three such lines (3e9) exceed 2,147,483,647.
    const ids = ['1', '2', '3'].map(
      (d) =>
        `${d.repeat(8)}-${d.repeat(4)}-4${d.repeat(3)}-8${d.repeat(3)}-${d.repeat(12)}`,
    );
    const reserve = ids.map((id) => [
      { id, name: 'Pricey', price_cents: 10_000_000 },
    ]);
    const { service, txQuery } = serviceWith(reserve, []);

    const error: unknown = await service
      .placeOrder(customer, {
        items: ids.map((productId) => ({ productId, quantity: 100 })),
      })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).details).toEqual([
      { field: 'items', messages: ['ORDER_TOTAL_TOO_LARGE'] },
    ]);
    // Only the three reserve UPDATEs ran; no INSERT into orders.
    expect(txQuery).toHaveBeenCalledTimes(3);
  });
});
