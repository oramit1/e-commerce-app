import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import type { ChatMessageDto, ChatResponse } from './api.models';

@Injectable({ providedIn: 'root' })
export class ChatApi {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}/chat`;

  send(messages: ChatMessageDto[]): Observable<ChatResponse> {
    return this.http.post<ChatResponse>(this.url, { messages });
  }
}
