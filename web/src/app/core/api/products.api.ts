import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import type { CreateProductBody, CursorPage, Product, UpdateProductBody } from './api.models';

export interface ProductListParams {
  search?: string;
  cursor?: string | null;
  limit?: number;
  /** Admin only; the API ignores it for customers. */
  includeInactive?: boolean;
}

@Injectable({ providedIn: 'root' })
export class ProductsApi {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/products`;

  list({ search, cursor, limit, includeInactive }: ProductListParams = {}): Observable<
    CursorPage<Product>
  > {
    let params = new HttpParams();
    if (search) params = params.set('search', search);
    if (cursor) params = params.set('cursor', cursor);
    if (limit) params = params.set('limit', limit);
    if (includeInactive) params = params.set('includeInactive', true);
    return this.http.get<CursorPage<Product>>(this.baseUrl, { params });
  }

  get(id: string): Observable<Product> {
    return this.http.get<Product>(this.url(id));
  }

  create(body: CreateProductBody): Observable<Product> {
    return this.http.post<Product>(this.baseUrl, body);
  }

  update(id: string, body: UpdateProductBody): Observable<Product> {
    return this.http.patch<Product>(this.url(id), body);
  }

  /** Relative change; the API applies it atomically and answers 409 STOCK_BELOW_ZERO if it can't. */
  adjustStock(id: string, delta: number): Observable<Product> {
    return this.http.post<Product>(`${this.url(id)}/stock-adjustments`, { delta });
  }

  private url(id: string): string {
    return `${this.baseUrl}/${encodeURIComponent(id)}`;
  }
}
