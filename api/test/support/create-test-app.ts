import type { INestApplication, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import { LLM_CLIENT } from '../../src/modules/chat/llm/llm-client.js';
import { MockLlmClient } from '../../src/modules/chat/llm/mock.client.js';

/**
 * Boots the real AppModule with the production pipeline; extra controllers exist only in tests.
 * The LLM is always a MockLlmClient here, whatever LLM_PROVIDER says, so no e2e test can ever
 * call the real model. Pass your own mock to script its answers.
 */
export async function createTestApp(
  extraControllers: Type<unknown>[] = [],
  llm: MockLlmClient = new MockLlmClient(),
): Promise<INestApplication<App>> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
    controllers: extraControllers,
  })
    .overrideProvider(LLM_CLIENT)
    .useValue(llm)
    .compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>();
  configureApp(app);
  await app.init();
  return app;
}
