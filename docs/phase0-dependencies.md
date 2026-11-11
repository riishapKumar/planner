# Phase 0 dependency review

## Readiness test dependency

The persistence correction adds only pinned **fake-indexeddb 6.2.8** as a
development dependency, with no production dependency change. It supplies actual
asynchronous IndexedDB transaction semantics to Node/jsdom tests; production uses
the browser API. The targeted install reported zero findings. Fresh full and
production audits belong to the integrated readiness gates, rather than the
unchanged-lockfile audit snapshot below. No forced overrides or audit suppression
were introduced. See the [maintainer's test implementation](https://github.com/dumbmatter/fakeIndexedDB).

## Historical audit status — 2026-11-10

DEP-02 is closed as an upstream affected-range correction. The
[reviewed minimatch advisory](https://github.com/advisories/GHSA-g3hv-75wg-m249),
updated 2026-11-04, now lists `>=7.0.0, <11.0.1`; the unchanged installed and
locked version is 3.1.5. Fresh production and full `npm audit --json` both report
zero findings. No dependency update, override, suppression or lint downgrade
produced that result. See [the audit evidence](phase0-audit-storage.md#dep-02-applicability-update).
The original seven moderate findings and the investigation below remain
historical evidence; their former open status is superseded by this update.

## Historical review — 2026-10-31

Reviewed 2026-10-31 against the captured initial full `npm audit --json` and
package-lock, with read-only npm registry metadata and maintainer advisories.
The initial report contains **21 affected package entries: 9 high, 12 moderate**;
these include inherited dependency findings, not 21 independent vulnerabilities.
The production-only audit reports **0**. This review changes no packages and
does not claim that the proposed updates or final audit have already passed.

## Compatible updates for the browser-acceptance increment

Keep React 18, Tailwind 3, ESLint 9 and the React Vite plugin 4. The following
targets fit the current parent ranges; stop development servers before changing
the installation on Windows, inspect the lock diff, then rerun the required
lint/build/unit/browser gates and both audit modes.

| Initial finding | Classification / relevant input | Patched floor; checked compatible target |
|---|---|---|
| `vitest` + `@vitest/mocker` (moderate) | Development/test-server mock registration can expose files or inject served modules; not a production component | `4.1.12`; update Vitest and its coupled packages together |
| `postcss` (high) | Build-time CSS source-map paths, including attacker-controlled CSS/maps | `8.5.23`; target `8.5.32` |
| `nanoid` (high) | Build-tool dependency, generator size edge cases | `3.3.18`; target `3.3.20` |
| `source-map-js` (high) | Build-time source-map section offsets can exhaust processing | `1.2.2`; target `1.2.2` |
| `postcss-selector-parser` (moderate) | Build-time selector parsing recursion/CPU exhaustion | `6.1.5`; target `6.1.5` |
| `browserslist` (high) | Build-time query/cache or custom stats input | `4.28.7`; target `4.29.5` |
| `baseline-browser-mapping` (moderate) | Build-time invalid input can terminate the process | `2.11.0`; target `2.11.34` |
| `brace-expansion` (high) | Tooling glob expansion can exhaust CPU/stack | `1.1.21`; target `1.1.21` |
| `js-yaml` (high) | Lint configuration YAML merge-key processing | `4.3.2`; target `4.3.2` |
| `undici` (high) | jsdom's Node-side HTTP stack: network/cache/TLS and resource-exhaustion defects | `7.30.1`; target `7.30.1` |
| `zod` (high) | React-hooks lint tooling schema validation, oversized constrained collections | `4.6.6`; target `4.6.7` |

The registry confirms `jsdom@29.1.1` accepts `undici ^7.25.0`, the React-hooks
linter accepts Zod 4, and Tailwind/postcss-nested accept selector-parser 6.1.x.
No cross-major transitive override is needed for these targets. Suggested commands:

```sh
npm install --save-dev vitest@^4.1.12 postcss@^8.5.32
npm update baseline-browser-mapping brace-expansion browserslist js-yaml nanoid postcss-selector-parser source-map-js undici zod
```

These are recommendations, not recorded execution. Check every resolved version
against the table afterward. The primary advisories explain the
[Vitest mock-registration fix](https://github.com/vitest-dev/vitest/security/advisories/GHSA-qxg6-89mg-rqv8),
[PostCSS source-map fix](https://github.com/postcss/postcss/security/advisories/GHSA-fxqj-rqcc-2cmp),
and [Undici TLS fix](https://github.com/nodejs/undici/security/advisories/GHSA-2m5v-pch6-74hx).
The initial audit retains the other advisory IDs and affected ranges.

## Separate dependency PR: Vite 5 to the patched Vite 6 line

Track as **DEP-01**, a separate reviewable PR after browser-test integration.
Vite `5.4.21` is the latest 5.x patch observed and remains affected; ordinary
5.x-compatible updates cannot clear its Vite and esbuild findings. The developer
server has real file-access and Windows editor-command exposure, so development
dependencies are not automatically harmless. The maintainer's
[Windows path-bypass advisory](https://github.com/vitejs/launch-editor/security/advisories/GHSA-587h-7wmj-h5pm)
identifies Vite `6.4.4` as patched for that issue; the
[6.4.5 changelog](https://github.com/vitejs/vite/blob/v6.4.5/packages/vite/CHANGELOG.md)
includes an additional filesystem check correction.

**Vite 6.4.5 is sufficient for the Vite ranges in this captured report.** The
[official supported-release policy](https://vite.dev/releases) explicitly lists
6.4 as receiving security backports. Registry metadata for 6.4.5 uses Rollup 4
and `esbuild ^0.25.0`, clearing the reported esbuild `<=0.24.2` range; see the
[esbuild maintainer advisory](https://github.com/evanw/esbuild/security/advisories/GHSA-67mh-4wv8-2f99).
React plugin `4.7.0` declares Vite 6 support, and Vitest `4.1.12` accepts Vite 6.
The installed Node 24 CI line meets these tool requirements.

Proposed isolated migration:

```sh
npm install --save-dev vite@^6.4.5
npm dedupe
npm ls vite @vitejs/plugin-react vitest
```

Verify Vitest resolves a compatible patched Vite too: the original lock has a
separate nested Vite `8.0.16`, which is also reported. Prefer deduplication to the
supported root 6.4.5 over retaining an old nested copy. No forced override is
recommended without checking the final tree.

This is still a major migration from Vite 5; review the
[official 5-to-6 migration guide](https://v6.vite.dev/guide/migration.html) and run
all gates, including hot reload and Chromium/WebKit journeys. Vite 8 is not
required by these advisories: it switches the bundler/toolchain to Rolldown and
falls outside plugin-react 4's declared peer range. Do not bury that larger
migration inside Phase 0 feature work. Until DEP-01 lands, keep the dev server
local and do not expose its editor/filesystem endpoints to untrusted clients;
this reduces exposure but does not replace the patch. Do not report all audits
clean while the Vite 5 findings remain.

## Tracked residual: minimatch and inherited ESLint findings

Track **DEP-02 — moderate, applicability/range investigation**, owned by the
maintainer handling dependency updates. The initial report flags minimatch
`<11.0.1` and propagates it through seven package entries: minimatch, ESLint,
eslint-utils, config-array, eslintrc, jsx-a11y and the React linter.

The [maintainer advisory](https://github.com/isaacs/minimatch/security/advisories/GHSA-g3hv-75wg-m249)
specifically describes minimatch `10.2.6` preprocessing with
`optimizationLevel >= 2`; the registry audit range is broader. The installed
`3.1.5` code has neither `optimizationLevel` nor `firstPhasePreProcess`. This is
evidence that the described path differs, **not proof that all 3.x inputs are
safe**. This planner supplies committed lint globs, not user-task data, to the
affected tooling. Residual exposure is development/CI resource exhaustion;
no affected production dependency is reported.

Do not force minimatch 11 into consumers expecting the 3.x callable CommonJS
API. Do not accept the audit resolver's suggested ESLint 4 downgrade or bypass
jsx-a11y's ESLint 9 peer ceiling with ESLint 10. Those changes can remove working
lint/accessibility protection without establishing compatibility.

DEP-02 closure requires either upstream correction/confirmation of the affected
range, a maintained compatible 3.x patch, or a separately validated consumer
upgrade. Recheck at the next dependency-update review and before Phase 1
implementation; retain the advisory in the final acceptance limitations until
resolved. Do not suppress the audit entry or call it a confirmed false positive.

## Executed remediation and final verification

Compatible updates in E were applied exactly through named package targets,
without `audit fix --force` or cross-major transitive overrides. The fresh
installation reported nine affected entries (eight moderate, one high), with
zero production findings.

F upgrades only Vite's declared major line to `^6.4.5` and deduplicates the lock.
`npm ls` confirms plugin-react 4.7.0, Vitest 4.1.12 and its mocker all use **Vite
6.4.5**, with esbuild **0.25.12**, PostCSS **8.5.32**, and no old nested Vite 8.
React 18, Tailwind 3, the React plugin 4 and ESLint 9 remain on their existing
major lines. A fresh Windows `npm ci` succeeded with servers stopped.

Final results: lint zero warnings; build passed; 843 Vitest tests in 39 files
passed; Chromium 104 passed / 8 justified skips; WebKit 92 passed / 20 justified
skips. No unexpected/flaky browser failures. Full-browser BFCache/zoom probes on
this host use installed Chrome as documented. A separate copied-source Vite
6.4.5 dev-server smoke verified React Fast Refresh and CSS HMR without document
reload, preserved a task's unsaved draft, and retained committed edits after a
real reload; no application source was changed by that probe.

Final `npm audit --omit=dev --json`: **zero** findings. Full audit: **seven
moderate package entries, zero high/critical**, all inherited from the one
minimatch advisory under DEP-02. Full audit therefore exits nonzero and is
reported/tracked rather than suppressed. DEP-01 is remediated by F; DEP-02 stays
open for upstream confirmation or a compatible patch before Phase 1
implementation. This is not a claim that the whole dependency tree is audit-clean.
