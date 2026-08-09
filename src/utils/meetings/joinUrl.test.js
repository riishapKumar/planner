import { describe, it, expect } from 'vitest';
import { isSafeJoinUrl, detectProvider, providerLabel } from './joinUrl';

describe('isSafeJoinUrl', () => {
  it('accepts http and https', () => {
    expect(isSafeJoinUrl('https://teams.microsoft.com/l/meetup-join/abc')).toBe(true);
    expect(isSafeJoinUrl('http://example.com/room')).toBe(true);
  });

  // A pasted join link is untrusted input that becomes an anchor href.
  it('rejects javascript: and data: URLs', () => {
    expect(isSafeJoinUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeJoinUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
  });

  it('rejects other schemes', () => {
    expect(isSafeJoinUrl('file:///etc/passwd')).toBe(false);
    expect(isSafeJoinUrl('msteams:/l/meetup-join/abc')).toBe(false);
  });

  it('rejects junk, empty and non-strings', () => {
    expect(isSafeJoinUrl('not a url')).toBe(false);
    expect(isSafeJoinUrl('')).toBe(false);
    expect(isSafeJoinUrl('   ')).toBe(false);
    expect(isSafeJoinUrl(null)).toBe(false);
    expect(isSafeJoinUrl(undefined)).toBe(false);
  });

  it('tolerates surrounding whitespace from a paste', () => {
    expect(isSafeJoinUrl('  https://zoom.us/j/123  ')).toBe(true);
  });
});

describe('detectProvider', () => {
  it('recognizes Teams links', () => {
    expect(detectProvider('https://teams.microsoft.com/l/meetup-join/19%3ameeting')).toBe('teams');
    expect(detectProvider('https://teams.live.com/meet/123')).toBe('teams');
  });

  it('recognizes Zoom, Meet and Webex', () => {
    expect(detectProvider('https://zoom.us/j/123')).toBe('zoom');
    expect(detectProvider('https://acme.zoom.us/j/123')).toBe('zoom');
    expect(detectProvider('https://meet.google.com/abc-defg-hij')).toBe('meet');
    expect(detectProvider('https://acme.webex.com/meet/x')).toBe('webex');
  });

  it('falls back to "other" for an unknown host', () => {
    expect(detectProvider('https://example.com/room/1')).toBe('other');
  });

  // Guards the host regexes against a lookalike domain.
  it('does not match a lookalike domain', () => {
    expect(detectProvider('https://notzoom.us/j/123')).toBe('other');
    expect(detectProvider('https://teams.microsoft.com.evil.test/x')).toBe('other');
  });

  it('returns null for an unsafe or invalid url', () => {
    expect(detectProvider('javascript:alert(1)')).toBeNull();
    expect(detectProvider('')).toBeNull();
  });
});

describe('providerLabel', () => {
  it('labels known providers', () => {
    expect(providerLabel('teams')).toBe('Teams');
    expect(providerLabel('meet')).toBe('Google Meet');
  });

  it('falls back for unknown/other', () => {
    expect(providerLabel('other')).toBe('meeting');
    expect(providerLabel(null)).toBe('meeting');
  });
});
