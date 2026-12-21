import { HealthController } from './health.controller.js';

describe('HealthController', () => {
  it('reports the API as ok', () => {
    expect(new HealthController().check()).toEqual({ status: 'ok' });
  });
});
