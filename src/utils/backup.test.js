import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { downloadBackup } from './backup';

// downloadBackup builds a JSON blob and triggers an anchor download. jsdom has
// no real Blob-URL or navigation, so we stub the URL helpers and capture the
// blob + the anchor click.
describe('downloadBackup', () => {
  let created, clicked, revoked, origCreate, origRevoke;

  beforeEach(() => {
    created = [];
    clicked = 0;
    revoked = [];
    origCreate = URL.createObjectURL;
    origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn((blob) => { created.push(blob); return 'blob:mock-url'; });
    URL.revokeObjectURL = vi.fn((url) => { revoked.push(url); });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => { clicked += 1; });
  });

  afterEach(() => {
    URL.createObjectURL = origCreate;
    URL.revokeObjectURL = origRevoke;
    vi.restoreAllMocks();
  });

  const readBlob = (blob) => new Promise((res) => {
    // jsdom Blob supports .text()
    if (typeof blob.text === 'function') { blob.text().then(res); return; }
    res('');
  });

  it('serializes the wrapper as { version, state } and clicks a download link', async () => {
    const state = { plans: { p1: { id: 'p1' } }, tasks: {} };
    downloadBackup(state, 2);

    expect(created).toHaveLength(1);
    expect(clicked).toBe(1);
    expect(revoked).toEqual(['blob:mock-url']);

    const text = await readBlob(created[0]);
    const parsed = JSON.parse(text);
    expect(parsed).toEqual({ version: 2, state });
  });

  it('uses the JSON mime type for the blob', () => {
    downloadBackup({ tasks: {} }, 2);
    expect(created[0].type).toBe('application/json');
  });

  it('names the file planner-backup-<yyyy-MM-dd>.json', () => {
    let downloadName = null;
    const origSetter = Object.getOwnPropertyDescriptor(HTMLAnchorElement.prototype, 'download');
    // Capture whatever is assigned to a.download.
    Object.defineProperty(HTMLAnchorElement.prototype, 'download', {
      configurable: true,
      set(v) { downloadName = v; },
      get() { return downloadName; },
    });
    try {
      downloadBackup({ tasks: {} }, 2);
      expect(downloadName).toMatch(/^planner-backup-\d{4}-\d{2}-\d{2}\.json$/);
    } finally {
      if (origSetter) Object.defineProperty(HTMLAnchorElement.prototype, 'download', origSetter);
      else delete HTMLAnchorElement.prototype.download;
    }
  });

  it('embeds the passed schema version', async () => {
    downloadBackup({ tasks: {} }, 5);
    const parsed = JSON.parse(await readBlob(created[0]));
    expect(parsed.version).toBe(5);
  });
});
