# Secure contexts, deployment, and physical-phone testing

Planner uses an exclusive Web Lock to establish one workspace writer on an
origin. Additional tabs remain read-only, including navigation and preferences,
with export available. Acquiring ownership reloads saved content before editing.
This Phase 0 policy stays in place when an API is missing or denied; plain-HTTP
LAN editing is not enabled by weakening the ownership check.

## Deployment and localhost

Use HTTPS with a certificate trusted by the visiting device for deployment.
Web Locks are a secure-context API. Browsers also treat loopback addresses such
as `http://localhost:5173` and `http://127.0.0.1:5173` as potentially trustworthy
for local development. A private LAN address such as
`http://192.168.1.23:5173` is not loopback, even when the phone and computer share
Wi-Fi. This explains why that phone URL can load Planner but show the safe
read-only fallback. On the phone, `localhost` refers to the phone itself.
[Web Locks documentation](https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API)
and [secure-context rules](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Secure_Contexts)
describe these requirements and exceptions.

Changing scheme, hostname, or port changes the origin. HTTP and HTTPS storage
areas are separate; opening a new testing URL does not migrate an existing
workspace. Export/import a backup deliberately when moving test data. A phone's
browser also has its own local data; this app does not synchronize it with the
desktop. [The localStorage documentation](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage)
explains the protocol/origin separation.

## Simplest trusted-HTTPS phone workflow

1. Build the intended review commit with `npm ci` and `npm run build` (stop local
   servers before `npm ci` on Windows).
2. Publish `dist/` at the origin root of a static host with a valid HTTPS URL.
   For example, Netlify provides HTTPS at its generated `*.netlify.app` URL;
   its build command is `npm run build` and publish directory is `dist`.
   [Vite's static deployment guide](https://v6.vite.dev/guide/static-deploy) and
   [Netlify's HTTPS documentation](https://docs.netlify.com/manage/domains/secure-domains-with-https/https-ssl/)
   cover this workflow. `vite preview` is a local build check, not the production
   hosting service.
3. Open that HTTPS URL directly in the physical phone's browser. Resolve any
   certificate problem through the host configuration before testing.
4. Perform the device checks below, then use a disposable test workspace to
   exercise editing, reload, ownership handoff, Schedule, and Gantt. Record the
   device, OS/browser version, exact URL/origin, commit, and observed results.

This route needs no developer CA on the phone. These are instructions for a
future device run; no deployment or physical-phone test is claimed here.

## Optional local LAN HTTPS with mkcert

For developer-controlled devices, a locally trusted certificate can keep the
test server on the LAN. This is an optional, developer-run trust setup, not a
change performed by this documentation update. Install mkcert using its
[official instructions](https://github.com/FiloSottile/mkcert#installation), then
choose whether to install its development CA. Keep certificate keys outside the
repository. Replace the example IP with the computer's actual LAN address.

```powershell
$plannerCertDir = Join-Path $env:LOCALAPPDATA 'Planner-dev-certs'
New-Item -ItemType Directory -Path $plannerCertDir -Force
mkcert -install
mkcert -cert-file "$plannerCertDir\planner.pem" -key-file "$plannerCertDir\planner-key.pem" 192.168.1.23 localhost 127.0.0.1 ::1
$env:PLANNER_HTTPS_CERT = Join-Path $plannerCertDir 'planner.pem'
$env:PLANNER_HTTPS_KEY = Join-Path $plannerCertDir 'planner-key.pem'
```

Create an uncommitted `vite.https.local.mjs` beside `vite.config.js`:

```js
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { mergeConfig } from 'vite';
import baseConfig from './vite.config.js';

export default mergeConfig(baseConfig, {
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    https: {
      key: readFileSync(process.env.PLANNER_HTTPS_KEY),
      cert: readFileSync(process.env.PLANNER_HTTPS_CERT),
    },
  },
});
```

Run `npm run dev -- --config vite.https.local.mjs`, allow access on the intended
private test network, and open `https://192.168.1.23:5173` on the phone. Vite's
[`server.https` and host options](https://v6.vite.dev/config/server-options#server-https)
support this certificate configuration. The certificate must include the exact
IP or hostname used in the URL.

Trust on the development computer does not automatically extend to the phone.
The phone must trust the development CA certificate, `rootCA.pem`, from the
directory printed by `mkcert -CAROOT`. Transfer only that public CA certificate;
keep `rootCA-key.pem` private. mkcert is for development, not production. Its
[mobile-device instructions](https://github.com/FiloSottile/mkcert#mobile-devices)
describe the separate device trust step. On iOS/iPadOS, a manually installed
certificate profile also needs SSL/TLS trust enabled under Settings → General →
About → Certificate Trust Settings, as described by
[Apple](https://support.apple.com/en-gb/102390). Android trust paths depend on the
OS/browser and management policy; verify the resulting browser connection
instead of assuming installation was sufficient. Use the hosted-HTTPS workflow
if a test device cannot trust a local development CA.

## Verify on the actual device

Inspect the phone's open Planner tab and run:

```js
({
  origin: location.origin,
  secureContext: window.isSecureContext,
  hasWebLocks: typeof navigator.locks?.request === 'function',
});
```

Expect the intended HTTPS origin, `secureContext: true`, and `hasWebLocks: true`.
Also verify that the first Planner tab actually becomes editable and a second
tab on that same origin becomes read-only with export available. API presence
alone does not prove ownership acquisition succeeded. If the first tab remains
read-only, check browser support/policy and the displayed coordination message;
keep the protection enabled.

For Android Chrome, the official
[remote-debugging guide](https://developer.chrome.com/docs/devtools/remote-debugging/)
explains USB inspection through desktop `chrome://inspect#devices`. For an iPhone
or iPad, use [Safari's Web Inspector workflow](https://developer.apple.com/documentation/safari-developer-tools/inspecting-ios)
on a paired Mac. Inspect the phone page, not a desktop emulation of its dimensions.

Record physical-device evidence separately from Playwright's emulated phone
projects. No device certificates, security settings, or personal browser profiles
were changed while preparing this guide.
