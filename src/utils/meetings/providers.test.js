import { describe, it, expect } from 'vitest';
import { getProvider, outlookComposeProvider } from './providers';

describe('meeting provider fallback', () => {
  it.each(['constructor', '__proto__', 'toString', 'missing-provider'])('uses the registered fallback for %s', id => {
    expect(getProvider(id)).toBe(outlookComposeProvider);
  });
});
