import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import type { Order, ProposalResponse } from './api.models';

@Injectable({ providedIn: 'root' })
export class ProposalsApi {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/order-proposals`;

  /** 201 (new order) and 200 (already confirmed, same order) both mean success. */
  confirm(id: string): Observable<Order> {
    return this.http.post<Order>(`${this.baseUrl}/${encodeURIComponent(id)}/confirm`, null);
  }

  /** Idempotent: cancelling twice returns the cancelled proposal both times. */
  cancel(id: string): Observable<ProposalResponse> {
    return this.http.post<ProposalResponse>(
      `${this.baseUrl}/${encodeURIComponent(id)}/cancel`,
      null,
    );
  }
}
