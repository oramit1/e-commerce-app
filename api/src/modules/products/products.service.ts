import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { queryRowsOnce } from '../../common/database/query-rows.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import {
  NotFoundError,
  StockBelowZeroError,
  ValidationError,
} from '../../common/errors/app-error.js';
import {
  CURSOR_CREATED_AT_SQL,
  decodeCursor,
  encodeCursor,
} from '../../common/pagination/cursor.js';
import {
  DEFAULT_PAGE_LIMIT,
  toCursorPage,
  type CursorPage,
} from '../../common/pagination/cursor-page.js';
import { UserRole } from '../users/entities/user-role.enum.js';
import type { CreateProductDto } from './dto/create-product.dto.js';
import type { ListProductsQuery } from './dto/list-products.query.js';
import { ProductResponse, type ProductRow } from './dto/product.response.js';
import type { UpdateProductDto } from './dto/update-product.dto.js';
import { escapeLikePattern } from './search.js';

const PRODUCT_COLUMNS = `id, name, description, price_cents, stock, is_active, created_at, updated_at`;

interface ProductPageRow extends ProductRow {
  cursor_created_at: string;
}

const LIST_SQL = `
  SELECT ${PRODUCT_COLUMNS}, ${CURSOR_CREATED_AT_SQL} AS cursor_created_at
  FROM products
  WHERE ($1::boolean OR is_active = true)
    AND ($2::text IS NULL OR name ILIKE '%' || $2::text || '%' ESCAPE '\\')
    AND ($3::timestamptz IS NULL OR (created_at, id) < ($3::timestamptz, $4::uuid))
  ORDER BY created_at DESC, id DESC
  LIMIT $5`;

/** Catalog search for the chat assistant: active only, same escaped ILIKE as the list, optional max price. */
const SEARCH_ACTIVE_SQL = `
  SELECT ${PRODUCT_COLUMNS} FROM products
  WHERE is_active = true
    AND name ILIKE '%' || $1::text || '%' ESCAPE '\\'
    AND ($2::int IS NULL OR price_cents <= $2::int)
  ORDER BY created_at DESC, id DESC
  LIMIT $3`;

const GET_SQL = `
  SELECT ${PRODUCT_COLUMNS} FROM products
  WHERE id = $1 AND ($2::boolean OR is_active = true)`;

const INSERT_SQL = `
  INSERT INTO products (name, description, price_cents, stock)
  VALUES ($1, $2, $3, $4)
  RETURNING ${PRODUCT_COLUMNS}`;

/**
 * The only way stock changes for admins: one atomic conditional UPDATE. The row lock plus the
 * WHERE guard make concurrent adjustments serialize, so stock can never go below zero (C5, C6).
 */
const ADJUST_STOCK_SQL = `
  UPDATE products
  SET stock = stock + $2, updated_at = now()
  WHERE id = $1 AND stock + $2 >= 0
  RETURNING ${PRODUCT_COLUMNS}`;

/** Runs only after a failed adjustment, to choose the error. It never decides the update. */
const CURRENT_STOCK_SQL = `SELECT stock FROM products WHERE id = $1`;

/** DTO field → column. Identifiers come only from this map; every value is a bind parameter. */
const UPDATABLE_COLUMNS = {
  name: 'name',
  description: 'description',
  priceCents: 'price_cents',
  isActive: 'is_active',
} as const satisfies Record<keyof UpdateProductDto, string>;

const PRODUCT_NOT_FOUND_MESSAGE = 'Product not found';

@Injectable()
export class ProductsService {
  constructor(private readonly dataSource: DataSource) {}

  async list(
    query: ListProductsQuery,
    user: AuthUser,
  ): Promise<CursorPage<ProductResponse>> {
    const limit = query.limit ?? DEFAULT_PAGE_LIMIT;
    const cursor =
      query.cursor === undefined ? null : decodeCursor(query.cursor);
    const includeInactive = isAdmin(user) && query.includeInactive === true;
    const search = query.search ? escapeLikePattern(query.search) : null;

    const rows = await queryRowsOnce<ProductPageRow>(
      this.dataSource,
      LIST_SQL,
      [
        includeInactive,
        search,
        cursor?.createdAt ?? null,
        cursor?.id ?? null,
        limit + 1,
      ],
    );
    return toCursorPage(
      rows,
      limit,
      (row) => new ProductResponse(row),
      (row) => encodeCursor({ createdAt: row.cursor_created_at, id: row.id }),
    );
  }

  /** Active products whose name contains `term` (escaped), optionally at most maxPriceCents. */
  async searchActive(
    term: string,
    maxPriceCents: number | undefined,
    limit: number,
  ): Promise<ProductResponse[]> {
    const rows = await queryRowsOnce<ProductRow>(
      this.dataSource,
      SEARCH_ACTIVE_SQL,
      [escapeLikePattern(term), maxPriceCents ?? null, limit],
    );
    return rows.map((row) => new ProductResponse(row));
  }

  async getById(id: string, user: AuthUser): Promise<ProductResponse> {
    const [row] = await queryRowsOnce<ProductRow>(this.dataSource, GET_SQL, [
      id,
      isAdmin(user),
    ]);
    if (!row) {
      throw new NotFoundError(PRODUCT_NOT_FOUND_MESSAGE);
    }
    return new ProductResponse(row);
  }

  async create(dto: CreateProductDto): Promise<ProductResponse> {
    const [row] = await queryRowsOnce<ProductRow>(this.dataSource, INSERT_SQL, [
      dto.name,
      dto.description ?? null,
      dto.priceCents,
      dto.stock,
    ]);
    if (!row) {
      throw new Error('INSERT ... RETURNING returned no row');
    }
    return new ProductResponse(row);
  }

  async update(id: string, dto: UpdateProductDto): Promise<ProductResponse> {
    const assignments: string[] = [];
    const params: unknown[] = [id];
    for (const [field, column] of Object.entries(UPDATABLE_COLUMNS)) {
      const value = dto[field as keyof UpdateProductDto];
      if (value !== undefined) {
        params.push(value);
        assignments.push(`${column} = $${params.length}`);
      }
    }
    if (assignments.length === 0) {
      throw new ValidationError([
        { field: 'body', messages: ['At least one field must be provided'] },
      ]);
    }

    const [row] = await queryRowsOnce<ProductRow>(
      this.dataSource,
      `UPDATE products SET ${assignments.join(', ')}, updated_at = now()
       WHERE id = $1
       RETURNING ${PRODUCT_COLUMNS}`,
      params,
    );
    if (!row) {
      throw new NotFoundError(PRODUCT_NOT_FOUND_MESSAGE);
    }
    return new ProductResponse(row);
  }

  async adjustStock(id: string, delta: number): Promise<ProductResponse> {
    const [updated] = await queryRowsOnce<ProductRow>(
      this.dataSource,
      ADJUST_STOCK_SQL,
      [id, delta],
    );
    if (updated) {
      return new ProductResponse(updated);
    }

    const [current] = await queryRowsOnce<Pick<ProductRow, 'stock'>>(
      this.dataSource,
      CURRENT_STOCK_SQL,
      [id],
    );
    if (!current) {
      throw new NotFoundError(PRODUCT_NOT_FOUND_MESSAGE);
    }
    throw new StockBelowZeroError({
      productId: id,
      currentStock: current.stock,
      delta,
    });
  }
}

function isAdmin(user: AuthUser): boolean {
  return user.role === UserRole.ADMIN;
}
