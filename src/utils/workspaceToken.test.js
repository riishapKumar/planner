import { describe, expect, it } from 'vitest';
import { createWorkspaceToken } from './workspaceToken';

describe('createWorkspaceToken', () => {
  it('uses the native UUID API with its crypto receiver when available', () => {
    const source = { randomUUID() { expect(this).toBe(source); return 'native-token'; } };
    expect(createWorkspaceToken(source)).toBe('native-token');
  });

  it('uses all sixteen random bytes when randomUUID is unavailable on HTTP', () => {
    const source = {
      getRandomValues(bytes) {
        expect(this).toBe(source);
        expect(bytes).toBeInstanceOf(Uint8Array);
        expect(bytes).toHaveLength(16);
        bytes.set(Array.from({ length: 16 }, (_, index) => index));
        return bytes;
      },
    };
    expect(createWorkspaceToken(source)).toBe('00010203-0405-4607-8809-0a0b0c0d0e0f');
  });

  it('produces distinct valid v4 tokens with the browser random source fallback', () => {
    const source = { getRandomValues: bytes => globalThis.crypto.getRandomValues(bytes) };
    const tokens = Array.from({ length: 200 }, () => createWorkspaceToken(source));
    expect(new Set(tokens).size).toBe(tokens.length);
    for (const token of tokens) expect(token).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('does not silently substitute weak IDs when secure randomness is unavailable', () => {
    expect(() => createWorkspaceToken({})).toThrow('cannot create a secure workspace token');
    expect(() => createWorkspaceToken(null)).toThrow('cannot create a secure workspace token');
  });
});
