# Phase 0D — real BFCache ownership acceptance

> Historical note — 2026-11-10: the eight measured passes below remain evidence
> of these original journeys and genuine cached-document restoration. They did
> not cover the Chromium cache/grant race subsequently confirmed at `eb6deb15`.
> [AUD-COH-01](phase0-audit.md#aud-coh-01--storage-cache-coherence) remains P1
> OPEN and blocks merging draft PR #19; no coherence fix is delivered. The actual
> wrapper stays `{version, state}` and canonical/export schema remains 5.

Source under test: `6ef86b23fd93a6e7edb8c1eef0811316298ec6a2`, the storage
ownership/recovery increment. No application source or persisted contract was
changed for this acceptance probe.

## Evidence

The focused run passed **8 browser cases**: two journeys at 1440 × 1000 and
390 × 844 CSS pixels, in both light and dark themes. It used installed Chrome
156 in headless mode with a fresh isolated browser context per case. Phone
coverage is device emulation, not a physical phone.

Each case required both the original document UUID and a genuine browser
`pageshow` event whose `persisted` value was `true`. A fresh reload would generate
a different UUID and fail. The successful lifecycle was initial
`pageshow(false)`, then `pagehide(true)`, then `pageshow(true)`; the first journey
also recorded no Chromium `Page.backForwardCacheNotUsed` events. The Playwright
report attaches the lifecycle, actual browser version, and selected channel.
This is real navigation/restoration, rather than dispatching synthetic lifecycle
events. [Chrome's BFCache guide](https://web.dev/articles/bfcache) describes
`pageshow.persisted` as the restoration signal and explains why `pagehide` alone
does not prove caching.

1. Writer A navigates to a simple static away document. Waiting tab B acquires
   ownership, edits a task, and saves. Browser Back restores A's cached document;
   A becomes read-only, a real pointer click on its workspace control is blocked,
   and another away/back navigation cannot replace B's saved title. After B
   closes, A acquires ownership and displays B's latest title.
2. A's workspace saves deliberately fail, including its pagehide flush. B then
   acquires ownership and saves a newer title. Back restores A's cached document
   and its persistent unsaved-copy export. The downloaded schema-5 backup
   contains A's unsaved title. When B closes, A displays B's current saved title
   while the earlier unsaved copy remains exportable.

The browser-error guard found no unexpected application errors. Deliberately
induced save errors are explicitly allowlisted only in the second journey.
`e2e/bfcache.spec.js` passes ESLint with zero warnings.

## Harness requirements

- Run against a production build and preview server, avoiding the development
  server's HMR connection. This run used isolated port 4177. The final integrated
  suite can use its normal test port.
- Use the **full Chromium browser**, not `chromium-headless-shell`. The local
  headless shell reported `BackForwardCacheDisabledForDelegate` and
  `BrowsingInstanceNotSwapped`; it reloaded instead of restoring.
- The spec selects `channel: 'chromium'` by default, which uses Chromium's new
  headless mode, and removes only Playwright's default
  `--disable-back-forward-cache` argument using `ignoreDefaultArgs`. These are
  documented [Playwright launch options](https://playwright.dev/docs/api/class-browsertype#browser-type-launch).
- On this Windows host, the bundled full Chromium executable failed to launch
  with `spawn UNKNOWN`. The successful acceptance run explicitly used the
  installed Chrome channel through `BFCACHE_CHANNEL=chrome`; it did not silently
  relabel the headless shell as BFCache coverage. CI can use the default bundled
  full Chromium channel after `playwright install chromium`.
- Back navigation waits for `commit`, then asserts restored behavior. Waiting for
  a new `load` event stalls on an actual BFCache restore because the cached
  document is resumed rather than loaded again.

Focused Windows command, after building and configuring the preview test server:

```powershell
$env:BFCACHE_CHANNEL = 'chrome'
node node_modules/@playwright/test/cli.js test e2e/bfcache.spec.js --project=chromium-* --workers=2
```

The two tests explicitly skip under WebKit projects. Other WebKit acceptance
belongs to the integrated Phase 0 suite; no WebKit BFCache result is claimed here.
These targeted cases do not establish behavior for browser crashes, process
termination, arbitrary cache eviction, or tabs running an older app version that
does not participate in the lock protocol.
