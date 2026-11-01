# Phase 0C.1 final correction — colour-choice boundaries

This is a small A2 follow-up after the separately reviewable Vite security PR,
not another scheduling feature or toolchain change. The final rendered sweep
found that an unselected yellow colour-choice button had only **1.835:1** edge
contrast against its light panel. Its 2px border was transparent, so the yellow
fill was also the only visible control boundary. Colour information alone does
not exempt an interactive control's identifying boundary from the 3:1 check.

`ColorSwatchGroup` now uses a neutral gray-500 outline in light mode and gray-400
in dark mode for unselected choices. Selected gray-800/white outlines, contrast-
safe checkmarks, accessible names/pressed state and keyboard focus rings remain.
Border width was already 2px, so dimensions and layout do not change. The shared
component covers plan, bucket, member, label and priority palettes.

Real Chromium 156.0.8078.4 and WebKit 27.2 tested all twelve member-palette edges,
selection/checkmark and real Tab focus in light/dark at 1440px and emulated
390px. All eight cases passed, with the lowest measured edge contrast **4.626:1
light / 5.782:1 dark**, above the 3:1 functional-control threshold. JSON report
attachments retain the computed fill, border, surrounding colour and ratios;
the test would fail with the former transparent border. Palette fills are
colour information; the new neutral outlines identify the controls, and the
checkmark/pressed state identifies selection without relying on colour alone.

No data shape, schema version, storage policy, dependency or backend change.
The final browser assertions also measure completed Schedule and Gantt titles
explicitly. A Windows run reproduced a transient EPERM when reading a completed
download artifact, while the browser export itself succeeded; the shared test
reader now retries only EPERM/EBUSY for at most three seconds. Download failures,
other filesystem errors and canonical-data mismatches are not retried/ignored.
The full final regression results and exact pushed SHA/CI check are recorded in
the acceptance document and this branch's PR body. No general accessibility
certification or physical-device coverage is claimed.
