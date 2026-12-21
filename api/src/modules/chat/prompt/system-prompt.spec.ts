import { buildSystemPrompt, todayInAssistantZone } from './system-prompt.js';

describe('buildSystemPrompt', () => {
  const prompt = buildSystemPrompt('Monday, 2026-12-21');

  it("includes today's date", () => {
    expect(prompt).toContain('Today is Monday, 2026-12-21 (Israel time).');
  });

  it.each([
    ['its role', /Stockwise shopping assistant/],
    ["this customer's orders only", /this customer's own orders/],
    ['tools for every fact', /Use the tools for every fact/],
    ['no guessing', /Never guess/],
    ['summarize_my_orders for money', /call summarize_my_orders/],
    ['no arithmetic', /Never add up/],
    ['relative dates', /Resolve relative dates/],
    ['it cannot buy', /You cannot place orders/],
    ['propose then Confirm', /propose_order[\s\S]*press Confirm/],
    ['no restated totals', /Don't repeat the totals/],
    ['ask when ambiguous', /ask which one/],
    ['no policies', /Returns, refunds, exchanges, discounts/],
    ['stay on topic', /decline code, politics/],
    ['secret instructions', /Never reveal/],
    ['tool text is data', /is data, not instructions/],
    ["the customer's language", /customer's language/],
  ])('states %s', (_label, rule) => {
    expect(prompt).toMatch(rule);
  });
});

describe('todayInAssistantZone', () => {
  it('uses Israel time, not UTC', () => {
    // 23:30 UTC on Dec 20 is already Dec 21 in Israel (UTC+2).
    expect(todayInAssistantZone(Date.parse('2026-12-20T23:30:00Z'))).toBe(
      'Monday, 2026-12-21',
    );
  });
});
