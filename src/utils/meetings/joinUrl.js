// A pasted join link is untrusted text. Only ever treat http(s) URLs as
// linkable — a 'javascript:' or 'data:' URL must never become a clickable
// anchor. This is the app's first outbound-link surface.
export function isSafeJoinUrl(url) {
  if (typeof url !== 'string' || !url.trim()) return false;
  try {
    const { protocol } = new URL(url.trim());
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

const PROVIDERS = [
  { id: 'teams', label: 'Teams', match: /(^|\.)teams\.(microsoft|live)\.com$/ },
  { id: 'zoom', label: 'Zoom', match: /(^|\.)zoom\.(us|com)$/ },
  { id: 'meet', label: 'Google Meet', match: /(^|\.)meet\.google\.com$/ },
  { id: 'webex', label: 'Webex', match: /(^|\.)webex\.com$/ },
];

// Label the Join button after whatever the user actually pasted, so a Zoom or
// Meet link works just as well as a Teams one.
export function detectProvider(url) {
  if (!isSafeJoinUrl(url)) return null;
  const { hostname } = new URL(url.trim());
  const host = hostname.toLowerCase();
  return PROVIDERS.find(p => p.match.test(host))?.id ?? 'other';
}

export function providerLabel(providerId) {
  return PROVIDERS.find(p => p.id === providerId)?.label ?? 'meeting';
}
