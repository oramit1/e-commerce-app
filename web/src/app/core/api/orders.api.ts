import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import type { CursorPage, Order, PlaceOrderItem } from './api.models';

export interface OrderListParams {
  cursor?: string | null;
  limit?: number;
  /** Admin-only filter; the API ignores it for customers (A3). */
  userId?: string;
}

@Injectable({ providedIn: 'root' })
export class OrdersApi {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/orders`;

  place(items: PlaceOrderItem[]): Observable<Order> {
    return this.http.post<Order>(this.baseUrl, { items });
  }

  list({ cursor, limit, userId }: OrderListParams = {}): Observable<CursorPage<Order>> {
    let params = new HttpParams();
    if (cursor) params = params.set('cursor', cursor);
    if (limit) params = params.set('limit', limit);
    if (userId) params = params.set('userId', userId);
    return this.http.get<CursorPage<Order>>(this.baseUrl, { params });
  }
}
