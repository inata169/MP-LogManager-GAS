# Handover Context - 2026-12-21

## v2.6.0

The base is v2.5.0 (`09124ea`). See the [release notes](RELEASE_NOTES_v2.6.0.md) for the local deadline filters, responsive workspace, startup search fix and PWA icon correction. The pending v2.5.1 fixes are included in v2.6.0. Upgrading the Web App from v2.5.0 requires no GAS changes. The older storage migration precautions still apply to earlier versions.

Run `node --test web/tests/*.test.cjs` for date, storage and search regressions. Chromium checks used synthetic data, including a delayed first read, and a separate local Service Worker update test. OpenSpec tooling and the Playwright harness stayed outside the repository. Physical iPhone and live GAS checks remain pending.

## 2026-12-02

## Issue #25 working changes

The baseline and candidate standalone Apps Script projects live in the private `MP-LogManager-PR26-Test` Drive folder. Each uses its own fixed subfolder ID and checks the expected folder name and its parent. Both editor executions verified four synthetic Tasks and four Journal entries. The baseline uses the pre-PR full-array API and split storage. The candidate uses the indexed manifest after a successful one-record write. Each has an owner-only Web App deployment at version 1 with a `?type=benchmark` page. Both completed five rounds of live timing and verified each save by reading the edited Journal record back. The [OpenSpec design](openspec/changes/improve-collection-performance/design.md#live-apps-script-and-drive-benchmark) records the medians, fixture and timing limits.

The follow-up introduces the indexed v2 manifest on the first compatible record write. Tasks and Journal send a single record mutation with its expected revision. Lists use the manifest and details load on demand. IndexedDB reuses a validated list across app restarts. Current GAS still supports full-array reads, while indexed collections reject older full-array writes. The optional owner function `cleanupRetiredCollectionParts` moves eligible files to the Trash after retention. The new code requires shared-root deployment coordination plus isolated live GAS validation before release.

The initial tab renders before background preloading. Indexed writes reuse unchanged Drive parts. Manual Google sync uses the existing complete collection read when it needs the full task details. Storage tests cover legacy reads, the migration backup, multipart edits and interrupted publication. The editor-only GAS `/dev?type=startup` runners load the full app through a read-only adapter. Five desktop Chrome reloads confirmed IndexedDB persistence and a matching live GAS snapshot, with a median cached display of 138 ms. See the [startup conditions and raw timings](openspec/changes/improve-collection-performance/design.md#web-app-startup-on-live-test-data). Upgrade all GAS deployments sharing the same Drive roots before writing a manifest that references reused parts, as described in the [storage guide](docs/DRIVE_STORAGE.md).

The editor-only `/dev?type=startup` pages for both projects are ready for iPhone Safari. Open the baseline and candidate in a regular Safari tab signed in as the Apps Script editor. Press the measurement button once per version and keep the page in the foreground. Record the median display and confirmation times and the candidate's IndexedDB reuse count. An installed PWA startup check is separate from this Safari page.

The candidate's cache-first Tasks callback originally reused the offline-warning class during a normal live check. The iPhone screenshot showed that shared warning, which could also represent a real fallback. The corrected candidate test page displays a checking message while revalidation is pending and shows the warning only after a true cached fallback for the displayed tab. It now requires app-level Tasks and Journal read confirmation on all five rounds and identifies the failed collection if a read falls back. The final test document can still perform read-only refreshes after measurement.

The user completed five rounds per version in Chrome on the same iPhone on 2026-12-02. The median first display changed from 6,901 to 2,271 ms, reload display from 5,266 to 75 ms, and reload confirmation from 5,266 to 1,957 ms. Both collections finished live validation in every round. The candidate used IndexedDB on all five reloads. The [raw iPhone timings](openspec/changes/improve-collection-performance/design.md#startup-comparison-on-physical-iphone-chrome) cover both versions. Safari and installed PWA startup remain pending.

The same-device comparison confirms the performance improvement. PR #26 is still a draft. The follow-up cache-warning fix and test record are in the workspace. The [v2.5.0 release notes](RELEASE_NOTES_v2.5.0.md) record the iPhone comparison. Confirm the production Drive backups and GAS projects that share those files, then update the compatible GAS deployments before releasing the new Web App.

## Current Status
GitHub Pages and GitHub Releases serve v2.4.3 from commit `5a6db27`. The client sends one Journal snapshot at a time and retains failed drafts independently of the active editor. Images are stored in a dedicated Drive folder and the Journal JSON contains their keys. The published app saved and reopened a pasted PNG through the version 6 deployment. The image-only save took about 14 seconds in this run and kept New Entry available. The labeled production test entry remains. The Drive storage guide covers migration and backups.

The v2.4.2 Web App places Journal save status and size warnings below the editor actions. The service worker revalidates the HTML on online navigation and reloads assets when installing a new cache.

The Web App v2.4.1 follow-up addresses the Journal notification position and default title, and adds keyboard saving to Journal and Tasks. The v2.4.0 tag and GitHub Release are available from commit `6f07081`.

The MP-LogManager API deployment opened by the user now runs Apps Script version 6. It preserves the existing URL, execution identity, access setting, Drive file IDs and sync functions. Ping, both collection reads and a missing-image lookup passed on this URL. The other production deployment was last recorded at version 5 and was outside this update. The verified backup folder in the owner's Drive has the prefix `MP-LogManager backup v2.4.0`. `docs/DRIVE_STORAGE.md` covers the storage and recovery paths.

## v2.4.0 Verification and Notes

- Node storage tests exercise folder and file-ID modes, UTF-8 boundaries, existing multi-megabyte arrays, retry, and part creation, publishing, cleanup, and corruption failures.
- Local GAS mocks exercised write/sync guards, endpoint-scoped cache behavior, and successful requests despite cache quota errors.
- Chrome at 1280 px and a 390 px viewport verified two-part Tasks and Journal search, preview modes, print output DOM, failed saves with retry, and offline reload. The renderer regression fixture passed all 16 checks.
- Apps Script verified two-part synthetic saves and reads for both collections before deployment. Both production URLs returned matching collection contents before and after the update.
- OpenSpec remains active for the pending physical iPhone preview and print check. The validation CLI was run locally from the existing OpenSpec installation in the adjacent working environment.
- The client continues to transfer complete collections. Google Calendar and Google Tasks sync remains manual.

## v2.3.4 Published Status
v2.3.4 is deployed, tagged, published as a GitHub Release, and physically verified on iPhone SE (3rd generation, 2022), iOS 26.6.1. It centralizes safe Markdown rendering, removes remaining reviewed dynamic HTML/event interpolation, protects unsaved Task edits and failed saves, adds accessible modal focus behavior, and permits page zoom. Data formats, GAS contracts, and Google sync semantics are unchanged.

## v2.3.4 Changes
- Shared `web/js/safe-render.js` owns Marked + DOMPurify 3.4.14 rendering and literal-text fail-closed behavior.
- Task/Journal lists, Journal print, diagnostics, and toasts no longer interpret external strings as application HTML.
- Task dirty close is shared by ×, Cancel, backdrop, and Escape. Actual save failure keeps the modal and input; accepted-but-unconfirmed GAS requests retain the existing completion policy.
- Task and Settings dialogs have names, initial focus, Tab wrapping, Escape, body lock, background inertness, and opener focus restoration.
- Viewport zoom prohibition is removed. No iPhone SE/device-name branch exists; CSS remains width-responsive.
- Asset queries and Service Worker cache are v2.3.4.
- Added `web/tests/security-regression.html` and `web/tests/journal-performance.html`.

## v2.3.4 Verification
- Passed: production JavaScript syntax; single approved dynamic `innerHTML` sink; 13/13 browser security regression; dirty close paths; failed-save retention; modal focus/body/background behavior; dark mode; 320×568, 375×667, 390×844, 430×932, landscape, iPad, and desktop layouts; non-iOS finite virtualization with 1,000/5,000 lines.
- Public GitHub Pages returned HTTP 200 for the v2.3.4 shared renderer, both test fixtures, and the v2.3.4 Service Worker.
- The user confirmed physical iPhone acceptance after deployment. The long-document fixture, selection/copy flow, zoom reachability, and PWA use had no reported failure; numerical device timings were not supplied.
- GitHub Release: `https://github.com/inata169/MP-LogManager-GAS/releases/tag/v2.3.4`
- OpenSpec archive: `openspec/changes/archive/2026-09-07-improve-web-editor-safety/`; live requirements are in `mobile-task-ux`, `web-security`, and `web-accessibility`.

## v2.3.3 Changes
- On iPhone/iPad, CodeMirror uses `viewportMargin: Infinity` only for the contenteditable Journal input so native long-press “Select All” covers the complete entry.
- Tasks add/edit uses accessible Edit/Preview tabs, a larger responsive details area, and reachable footer actions on small screens.
- Task Markdown source is preserved exactly for nonblank content; rendered HTML is never stored.
- The shared Tasks Markdown renderer sanitizes both list and preview HTML with vendored DOMPurify 3.4.14 and fails closed to escaped text when unsupported or unavailable.
- DOMPurify is loaded with SRI and included in the Service Worker precache.
- Asset query strings are `v2.3.3`; the Service Worker cache is `mp-logmanager-gas-v2-3-3`.
- The completed OpenSpec change is archived at `openspec/changes/archive/2026-09-07-add-task-markdown-preview/`; its requirements are merged into the live `mobile-task-ux` specification.
- The live `journal` specification records the verified iPhone full-document selection behavior.

## v2.3.3 Verification
- `node --check web/js/api.js`
- `node --check web/js/app.js`
- `node --check web/js/tasks.js`
- `node --check web/js/journal.js`
- `node --check web/sw.js`
- `openspec validate add-task-markdown-preview --strict --no-interactive`
- `openspec validate --specs --strict --no-interactive`
- Responsive browser, dark-mode, Markdown/XSS, exact-source, iOS selection-option, and offline Service Worker checks.
- Physical iPhone Safari/PWA long-press and copy verification completed successfully.

## v2.3.3 Known Follow-ups
- A future accessibility pass can add a complete modal focus trap and revisit the existing page zoom restriction.

## v2.3.2-r5 Follow-up
- Calendar manual sync diagnostics now use informational styling when GAS returns a readable result but Calendar visibility is not verified.
- Fallback, CORS-blocked, or unreadable Calendar sync responses remain warnings.
- Web asset query strings are `v2.3.2-r5`.
- Service Worker cache name is `mp-logmanager-gas-v2-3-2-r5`.
- Added `RELEASE_NOTES_v2.3.2-r5.md`.
- No app data format, GAS contract, or Calendar sync semantic changes were made.

## Post-release OpenSpec Maintenance
The following OpenSpec archive work happened after the `v2.3.2-r5` tag and GitHub Release, so it is repository maintenance rather than tagged release content.

- Archived completed OpenSpec changes:
  - `improve-save-load-mobile-task-sync`
  - `multi-entry-journal`
  - `automated-mobile-sync`
  - `add-journal-rich-editor`
  - `add-task-templates`
  - `add-compact-responsive-layout`
  - `add-google-sync`
- Created live OpenSpec specs for `data-performance`, `google-sync`, `journal`, `journal-layout`, and `mobile-task-ux`.
- Removed the archived-but-undeployed task-template requirement from current specs; `add-task-templates` remains archived documentation only until the Web App implements templates.
- Tightened `data-performance` large-data warnings to the implemented save-time byte-threshold behavior.
- Added the deployed multi-entry Journal behavior to the live Journal spec.
- Reconciled `add-google-sync` with the deployed manual-sync behavior and archived it.
- The live Google sync spec now covers settings, manual Calendar/Google Tasks sync requests, GAS setup/template endpoints, and that task save does not auto-sync.
- Follow-up: the live Google sync spec also preserves the deployed per-task Calendar opt-out behavior (`sync_calendar === false` excludes that task from manual Calendar sync).
- Documentation follow-up: `README.md`, `docs/GOOGLE_SYNC_SETUP.md`, and `docs/USER_MANUAL.md` now state that Google Calendar / Google Tasks sync is manual and task save does not auto-sync to Google services.

## What Changed In v2.3.2
- OpenSpec proposal adopted: `openspec/changes/improve-save-load-mobile-task-sync/`.
- OpenSpec documents were cleaned up in readable English UTF-8.
- Added diagnostic-only save/load metrics via `DataAPI.lastMetrics`.
- Added non-blocking JSON size warnings and clearer Tasks/Journal save feedback.
- Changed unconfirmed GAS save responses (`cors_blocked`, `requested (fallback)`) to warning feedback instead of confirmed success.
- Enlarged the iPhone Tasks detail textarea.
- Clarified that GAS connection test only verifies GAS ping, not Calendar sync.
- Added manual Calendar sync diagnostics for sent/skipped/completed task counts.
- Prevented duplicate manual sync requests while a sync is already running.
- Bumped web asset query strings and Service Worker cache name to `v2.3.2-r4`.
- Added `RELEASE_NOTES_v2.3.2.md`.

## Verification Completed
- `node --check web/js/api.js`
- `node --check web/js/app.js`
- `node --check web/js/tasks.js`
- `node --check web/js/journal.js`
- v2.3.2-r5: `node --check web/js/app.js`
- `openspec validate improve-save-load-mobile-task-sync --strict --no-interactive`
- `openspec validate add-google-sync --strict --no-interactive`
- `openspec validate --specs --strict --no-interactive`
- `openspec list`
- Google sync spec follow-up: `openspec validate --specs --strict --no-interactive`
- Manual browser verification:
  - Tasks save OK.
  - Journal save OK.
  - iPhone Tasks detail field expanded and usable.
  - GAS ping messaging is distinct from Calendar sync diagnostics.
  - Manual Calendar sync creates events.
  - Sync-button repeated taps do not create duplicate events.

## Important Constraints Preserved
- No JSON schema or top-level data structure changes.
- No GAS API contract changes.
- No Calendar sync semantic changes.
- No stable Calendar event matching, event ID persistence, upsert behavior, deduplication, JSON splitting, differential save, or archive migration.
- Save does not automatically sync Calendar events; manual sync is still required.

## Local Workspace Notes
- `.codex-tools/` exists locally and contains portable `node`, `npm`, `gh`, and OpenSpec CLI tooling.
- `.codex-tools/` is intentionally not committed because it is PC-specific and large.
- Added `docs/DEV_SETUP.md` for recommended per-PC setup, validation commands, local-only tooling, and Windows/PowerShell UTF-8 precautions.
- Removed merged cleanup branches `codex-fix-openspec-review-docs` and `codex-archive-add-google-sync` locally and from `origin`.

## Suggested Next Work
- Plan larger v2.3.4+ work separately:
  - stable Calendar matching
  - event ID persistence
  - dedup/upsert improvements
  - JSON splitting
  - differential save
  - archive migration
- Continue UI/PWA polish:
  - mobile Journal Markdown display tuning
  - offline notification/icon polish

## Recent History
- 2026-06-03: v2.3.1 Tasks density and README screenshot update completed.
- 2026-06-02: v2.3.0 Journal dense responsive layout completed.
- 2026-04-02: v2.2.5 Google sync setup reliability completed.
- 2026-03-30: v2.0.0 Google Drive + GAS migration completed.
