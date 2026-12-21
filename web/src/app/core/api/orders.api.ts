import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import type { CursorPage, Order, PlaceOrderItem } from './api.models';

@Injectable({ providedIn: 'root' })
export class OrdersApi {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/orders`;

  place(items: PlaceOrderItem[]): Observable<Order> {
    return this.http.post<Order>(this.baseUrl, { items });
  }

  list({ cursor, limit }: { cursor?: string | null; limit?: number } = {}): Observable<
    CursorPage<Order>
  > {
    let params = new HttpParams();
    if (cursor) params = params.set('cursor', cursor);
    if (limit) params = params.set('limit', limit);
    return this.http.get<CursorPage<Order>>(this.baseUrl, { params });
  }
}
