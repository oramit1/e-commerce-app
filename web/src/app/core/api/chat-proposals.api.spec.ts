import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ChatApi } from './chat.api';
import { ProposalsApi } from './proposals.api';

describe('ChatApi and ProposalsApi', () => {
  let controller: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    controller = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    controller.verify();
  });

  it('POSTs the messages to /chat', async () => {
    const messages = [{ role: 'user' as const, content: 'hi' }];
    const reply = firstValueFrom(TestBed.inject(ChatApi).send(messages));

    const req = controller.expectOne(`${environment.apiUrl}/chat`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ messages });
    req.flush({ reply: 'Hello' });
    await expect(reply).resolves.toEqual({ reply: 'Hello' });
  });

  it('POSTs confirm and cancel to the proposal URLs', async () => {
    const api = TestBed.inject(ProposalsApi);
    const confirmed = firstValueFrom(api.confirm('p-1'));
    const confirmReq = controller.expectOne(`${environment.apiUrl}/order-proposals/p-1/confirm`);
    expect(confirmReq.request.method).toBe('POST');
    confirmReq.flush({ id: 'order-1' }, { status: 201, statusText: 'Created' });
    await expect(confirmed).resolves.toEqual({ id: 'order-1' });

    const cancelled = firstValueFrom(api.cancel('p-1'));
    const cancelReq = controller.expectOne(`${environment.apiUrl}/order-proposals/p-1/cancel`);
    expect(cancelReq.request.method).toBe('POST');
    cancelReq.flush({ id: 'p-1', status: 'CANCELLED' });
    await expect(cancelled).resolves.toMatchObject({ status: 'CANCELLED' });
  });
});
