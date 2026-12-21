import { escapeLikePattern } from './search.js';

describe('escapeLikePattern', () => {
  it.each([
    ['50%', '50\\%'],
    ['off_deal', 'off\\_deal'],
    ['back\\slash', 'back\\\\slash'],
    ['%_\\', '\\%\\_\\\\'],
    ['plain keyboard', 'plain keyboard'],
  ])('escapes %j as %j', (input, expected) => {
    expect(escapeLikePattern(input)).toBe(expected);
  });
});
