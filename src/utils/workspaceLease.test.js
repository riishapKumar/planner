import { describe, it, expect, vi } from 'vitest';
import { createWorkspaceLease, resetStoredWorkspace, WORKSPACE_LOCK } from './workspaceLease';
import { createTestLocks } from '../test/locks';
import { createPlannerRepository, SCHEMA_VERSION } from '../context/PlannerContext';

const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

describe('exclusive workspace lease', () => {
  it('grants exactly one writer and reloads a waiting tab only when it owns the lock', async () => {
    const locks = createTestLocks();
    let saved = 'before';
    const firstStatus = vi.fn(), secondStatus = vi.fn(), secondLoad = vi.fn(() => saved);
    const first = createWorkspaceLease({ locks, onAcquire: vi.fn(), onStatus: firstStatus });
    const second = createWorkspaceLease({ locks, onAcquire: secondLoad, onStatus: secondStatus });
    expect(first.ownsLock).toBe(true);
    expect(second.ownsLock).toBe(false);
    expect(secondStatus).toHaveBeenCalledWith('readonly');
    expect(secondLoad).not.toHaveBeenCalled();
    await settle();
    saved = 'latest';
    first.release();
    expect(first.ownsLock).toBe(false);
    await settle();
    expect(second.ownsLock).toBe(true);
    expect(secondLoad).toHaveReturnedWith('latest');
    expect(secondStatus).toHaveBeenLastCalledWith('writer');
    second.release();
  });

  it('aborts queued ownership when a stale tab closes', async () => {
    const locks = createTestLocks();
    const first = createWorkspaceLease({ locks, onAcquire: vi.fn(), onStatus: vi.fn() });
    const staleLoad = vi.fn();
    const second = createWorkspaceLease({ locks, onAcquire: staleLoad, onStatus: vi.fn() });
    await settle();
    second.release();
    first.release();
    await settle();
    expect(staleLoad).not.toHaveBeenCalled();
    expect(second.ownsLock).toBe(false);
  });

  it('does not enable writes when Web Locks are missing or reject', async () => {
    const onAcquire = vi.fn(), onStatus = vi.fn();
    const unsupported = createWorkspaceLease({ locks: {}, onAcquire, onStatus });
    expect(unsupported.ownsLock).toBe(false);
    expect(onStatus).toHaveBeenLastCalledWith('unsupported');
    const unavailable = createWorkspaceLease({ locks: { request: () => Promise.reject(new Error('denied')) }, onAcquire, onStatus });
    await settle();
    expect(unavailable.ownsLock).toBe(false);
    expect(onStatus).toHaveBeenLastCalledWith('unavailable');
    expect(onAcquire).not.toHaveBeenCalled();
  });

  it('ignores a late lock grant after cleanup (including StrictMode cleanup)', async () => {
    let grant;
    const onAcquire = vi.fn();
    const lease = createWorkspaceLease({ locks: { request: (_name, _options, callback) => { grant = callback; return new Promise(() => {}); } }, onAcquire, onStatus: vi.fn() });
    lease.release();
    await grant({ name: WORKSPACE_LOCK });
    expect(onAcquire).not.toHaveBeenCalled();
    expect(lease.ownsLock).toBe(false);
  });

  it('backs up before reset and refuses reset while another tab owns the lock', async () => {
    const locks = createTestLocks();
    const createRepository = vi.fn(createPlannerRepository);
    const raw = '{broken json';
    localStorage.setItem('planner_v1', raw);
    const writer = createWorkspaceLease({ locks, onAcquire: vi.fn(), onStatus: vi.fn() });
    expect((await resetStoredWorkspace(locks, createRepository)).ok).toBe(false);
    expect(localStorage.getItem('planner_v1')).toBe(raw);
    expect(createRepository).not.toHaveBeenCalled();
    writer.release();
    await settle();
    expect((await resetStoredWorkspace(locks, createRepository)).ok).toBe(true);
    expect(localStorage.getItem('planner_v1')).toBe(raw);
    expect(createRepository).toHaveBeenCalledTimes(1);
    const repository = createPlannerRepository();
    expect((await repository.read()).wrapper.version).toBe(SCHEMA_VERSION);
    expect((await repository.exportStored()).recoveries.some(copy => copy.raw === raw)).toBe(true);
    await repository.close();
  });

  it('releases a native lock when cancelled during asynchronous acquisition', async () => {
    const locks = createTestLocks(); let finish;
    const status = vi.fn();
    const first = createWorkspaceLease({ locks, onAcquire: () => new Promise(resolve => { finish = resolve; }), onStatus: status });
    first.release(); finish(); await settle();
    expect(status).not.toHaveBeenCalledWith('writer');
    const next = createWorkspaceLease({ locks, onAcquire: vi.fn(), onStatus: vi.fn() });
    await settle(); expect(next.ownsLock).toBe(true); next.release();
  });

  it('rejects asynchronous acquisition without publishing writer or stranding ownership', async () => {
    const locks = createTestLocks(); const status = vi.fn();
    const first = createWorkspaceLease({ locks, onAcquire: async () => { throw new Error('storage denied'); }, onStatus: status });
    await settle(); expect(first.ownsLock).toBe(false); expect(status).toHaveBeenCalledWith('unavailable');
    const next = createWorkspaceLease({ locks, onAcquire: vi.fn(), onStatus: vi.fn() });
    await settle(); expect(next.ownsLock).toBe(true); next.release();
  });

  it('refuses reset without a schema-aware repository factory', async () => {
    const raw = '{unreadable data';
    localStorage.setItem('planner_v1', raw);
    expect(await resetStoredWorkspace(createTestLocks())).toMatchObject({ ok: false, reason: expect.stringMatching(/verified workspace repository/i) });
    expect(localStorage.getItem('planner_v1')).toBe(raw);
  });
  it('returns usable recovery errors when storage or coordination is unavailable', async () => {
    expect((await resetStoredWorkspace({}, createPlannerRepository)).ok).toBe(false);
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    try { expect((await resetStoredWorkspace(createTestLocks(), createPlannerRepository)).ok).toBe(false); }
    finally { spy.mockRestore(); }
  });
});
