# Daily Summary - 2026-12-21

## v2.6.0

- Added date filters and counts using the existing list records. Local midnight and resuming the app refresh the day. Tests include the start of daylight saving time.
- Updated Tasks, Journal and Settings with a shared theme. Preserved saved preferences and kept the navigation at the bottom on phones.
- Tested filtering without additional requests, search, task creation and completion, theme switching and Journal navigation on synthetic records in Chromium at nine widths from 320px to 1440px.

- Reproduced a missed detail-only match when a user starts a search during the first Tasks list read. The client now checks the query after receiving summaries and loads full records when needed. Added two Node regression tests.
- Rebuilt both PWA icons from the existing artwork as PNGs matching the manifest. The browser tab uses the cached 192px icon.
- With synthetic data, Chromium returned the matching task at 375px and 1280px without further input. Category filtering, completion visibility, sorting and all 16 rendering checks passed. A local upgrade from v2.5.0 replaced the app cache and loaded the shell and both icons offline.
- The GAS code, Drive format and manual Google sync are unchanged. No production data was used.

## 2026-12-02

## Issue #25 collection performance

- Created separate Baseline and Candidate Apps Script projects and test Drive subfolders under `MP-LogManager-PR26-Test`. Each project's setup run saved and read back four synthetic Tasks and four synthetic Journal entries.
- Measured five rounds per version in owner-only test Web Apps. Browser median timings changed from 4.188 to 2.145 s for the Tasks list, 4.600 to 1.700 s for the repeat check, 4.470 to 4.365 s for the Journal body, and 15.078 to 6.081 s for one Journal save. All ten saves passed readback. See the [benchmark method and results](openspec/changes/improve-collection-performance/design.md#live-apps-script-and-drive-benchmark).
- Ran five first-load and reload pairs per version on the full Tasks screen in Chrome with live test Drive data. Median first display fell from 10.465 to 2.309 s. On reload, Tasks appeared at 8.410 s on baseline and 0.138 s on candidate. The candidate then confirmed the current snapshot at 1.863 s. IndexedDB reuse and conditional GET passed in all five candidate reloads. See the [startup benchmark](openspec/changes/improve-collection-performance/design.md#web-app-startup-on-live-test-data).
- Prepared both editor-only startup pages for iPhone Safari. The pages now use a device-width viewport and show median timings and the candidate's confirmed IndexedDB reuse count. Physical Safari results are pending.
- Corrected the candidate's cache warning after the iPhone test showed the orange banner. Pending startup revalidation now displays a checking status. The visible tab's warning is set only when its load falls back to cached data. The candidate runner reports actual collection failures and only completes after both live reads pass in each round.
- The user ran both versions in Chrome on the same iPhone. The five-round medians changed from 6,901 to 2,271 ms for first display, 5,266 to 75 ms for display on reload, and 5,266 to 1,957 ms for confirmation on reload. Both collections finished live validation in every round and all five candidate reloads used IndexedDB. See the [iPhone results](openspec/changes/improve-collection-performance/design.md#startup-comparison-on-physical-iphone-chrome).
- The follow-up adds single-record saves, stable IDs, revision conflicts, and recovery after lost responses. Indexed saves read the root and affected part and defer Trash operations.
- Indexed lists load from the manifest, and the Web App fetches full records on demand. Journal requests the selected date. The Web App uses IndexedDB to reopen a cached list and check its version before permitting writes.
- Chromium verified desktop and mobile-width editing, independent views, stale drafts, Journal date and search behavior, recovery of a lost-response Task creation after reload, and unchanged-cache revalidation.
- The Web App requests the initial tab first. The background collection uses its own loading indicator and shares a pending read when opened.
- GAS reuses byte-identical parts and keeps the committed snapshot readable during failed writes. For a one-record edit across three parts, the Drive mock counted one new part and one trash operation instead of three each. The complete JSON request and the four file reads are retained.
- Chromium verified Tasks saves and Journal search on 1280 px and 390 px layouts with synthetic data. The OpenSpec design records measured timings, the record-level mutation design, and the remaining live tests.
- Safari and installed PWA startup checks, plus coordination of GAS deployments sharing Drive roots, remain pending.

## v2.4.3 Journal image attachments

- Added clipboard images and an image picker, thumbnails, enlargement, removal and print output. Journal JSON stores image keys and new images upload separately to Drive. Draft images can be recovered from IndexedDB.
- Chromium at 1280 px and 390 px verified paste, photo selection, image-only saves, navigation during upload, reload, preview, print and retry after an interrupted response. The GAS mock verified folder scoping and idempotent uploads.
- Updated the open MP-LogManager API deployment to Apps Script version 6 using the same URL and access setting. Verified the public endpoint's ping, Tasks and Journal reads, and scoped missing-image response. No production note or image was written during verification.
- Published v2.4.3 to GitHub Pages and GitHub Releases. In the published Web App, pasted a synthetic PNG, saved an image-only Journal entry using the version 6 deployment, and reopened and enlarged it after a browser reload. The save took about 14 seconds in this run and the New Entry control stayed enabled. The labeled test entry remains in Journal.
- The second GAS deployment and physical iPhone image acceptance remain pending.

## v2.4.3 Journal background save

- Removed the full-screen wait for Journal saves. Only conflicting actions wait for the outstanding request. Failed submissions have individual recovery drafts and large saves show their size details on demand.
- The GAS client now serializes the POST body once for both transmission and size measurement.
- Local Chromium checks used a 2,590 KiB request and an eight-second simulated response at 1280 px and 390 px. Tasks search, new entries, edits during a save, failure recovery after reload and unconfirmed responses passed.

## v2.4.2 Journal Save Feedback

- Moved Journal save results and size warnings into the editor layout below the buttons.
- Revalidate the app shell during online navigation and bypass the HTTP cache when building a new PWA cache.
- Chromium verified the v2.4.1-to-v2.4.2 PWA update and offline startup. A synthetic multi-megabyte Journal confirmed the New Entry button remained clickable with the size warning visible at desktop and mobile widths.

## v2.4.1 Web App Follow-up

- Moved Journal notices below the header and kept passive notices from intercepting clicks.
- Prefilled new and empty-day Journal entries with `Daily Log`. A nonblank memo can be saved with a blank title.
- Added Ctrl+S and Command+S to the Journal editor and Task add/edit dialog.

## v2.4.0 Implementation

- Added Journal LaTeX rendering for normal and side-by-side previews and print. The PWA caches the editor, renderer, and associated assets for offline use.
- Added legacy-compatible GAS storage that splits Tasks and Journal by UTF-8 size, backs up the pre-migration array, and publishes complete generations for the existing search paths.
- Fixed Journal local-date navigation, Markdown whitespace, failed-save draft retention, Task sorting fallback, and cache failures overriding successful reads and writes.
- Blocked full-snapshot saves and manual sync when a collection could not be read from its current GAS deployment.
- Passed six Drive-mock storage tests, 16 browser renderer checks, and eight strict OpenSpec validations. Chrome verified real search controls, preview modes, print content, draft retention and retry, and offline reload using a 390 px viewport.
- Published v2.4.0 to GitHub Pages and GitHub Releases. The v2.4.1 follow-up is the current Web App release.
- Updated both existing production GAS deployments to Apps Script version 5. Verified two-part saves and complete reloads with disposable Drive data. Verified pre-deployment backups against their originals and compared both production read interfaces before and after the update.
- Physical iPhone preview and print verification remains pending.

## v2.3.4 Security and Accessibility Release
v2.3.4 is deployed and physically verified. Task and Journal now share one DOMPurify-required renderer, ordinary external values are inserted as text, and persisted IDs no longer enter inline executable handlers.

### Completed Work
- Added `web/js/safe-render.js` and migrated Task preview/list plus Journal print.
- Rebuilt Task/Journal lists, connection diagnostics, and toast messages with DOM APIs.
- Added Task dirty-close protection and rollback-on-save-failure behavior.
- Added accessible Task/Settings modal focus lifecycle and enabled pinch zoom.
- Added 13-case safe-render regression and Journal 1,000/5,000-line performance fixtures.
- Bumped local assets and the Service Worker cache to v2.3.4.

### Verification
- Production JavaScript syntax and static dynamic-HTML sink checks passed.
- Browser safe-render suite passed 13/13 cases.
- Dirty Cancel/Escape/close/backdrop, failed save retention, modal focus wrapping/restoration, dark mode, and responsive layouts from 320×568 through iPad and desktop passed.
- Non-iOS fixed-height Journal fixture kept `viewportMargin: 10`; 1,000 and 5,000 lines completed without a crash.
- GitHub Pages served the v2.3.4 app, renderer, fixtures, and Service Worker successfully.
- The user confirmed physical iPhone SE (3rd generation, 2022), iOS 26.6.1 acceptance with no reported failure. Numerical device timings were not supplied.

### Preserved Constraints
- No data schema, GAS contract, or Google sync semantic changes.
- No device-name or iPhone SE-specific implementation branch.
- Published the `v2.3.4` tag and GitHub Release, then archived `improve-web-editor-safety` separately under `openspec/changes/archive/2026-09-07-improve-web-editor-safety/`.

## v2.3.3 iPhone Journal and Tasks UX
v2.3.3 fixes complete-text selection in long Journal entries on iPhone and adds a spacious, safe Markdown editing flow to Tasks without changing stored data formats or GAS contracts.

### Completed Work
- Configured CodeMirror to render the full Journal document on iPhone/iPad contenteditable input so native long-press “Select All” reaches every line.
- Kept CodeMirror virtualization unchanged on desktop and non-iOS devices.
- Added accessible Edit/Preview tabs to the Task add/edit modal and enlarged the responsive details area.
- Preserved the original Markdown source through preview and save.
- Added vendored DOMPurify 3.4.14 with integrity metadata and offline precaching.
- Sanitized the shared Tasks Markdown renderer for both the task list and editor preview, with an escaped-text fallback when sanitization is unavailable.
- Bumped local web assets and the Service Worker cache to v2.3.3.
- Archived `add-task-markdown-preview` after deployment and merged its requirements into the live `mobile-task-ux` specification.
- Added the verified iPhone full-document selection behavior to the live `journal` specification.
- Updated README, user manual, release notes, Todo, and handover documentation.

### Verification
- JavaScript syntax checks for `api.js`, `app.js`, `tasks.js`, `journal.js`, and `sw.js`.
- Strict validation of the active change and all live OpenSpec specs.
- Responsive browser checks at 320×568, 390×844, and desktop widths, including dark mode.
- Markdown positive cases, hostile HTML/URL sanitization cases, exact-source preservation, and sanitizer fail-closed behavior.
- iOS/non-iOS CodeMirror option regression checks and offline Service Worker reload.
- Physical iPhone Safari/PWA verification confirmed native long-press “Select All” and copy cover the complete Journal entry.

### Preserved Constraints
- No JSON schema or top-level data structure changes.
- No GAS API contract changes.
- No Calendar sync semantic changes; task save still does not automatically sync Google services.
- The deployed OpenSpec change is archived under `openspec/changes/archive/2026-09-07-add-task-markdown-preview/`.

## v2.3.2-r5 Release Completed
v2.3.2-r5 was prepared as a small follow-up release for Calendar sync diagnostic feedback. The app behavior remains unchanged: readable GAS sync results that do not verify Calendar visibility are informational diagnostics, while fallback/CORS/unreadable responses remain warnings.

### r5 Completed Work
- Confirmed `main` includes PR #12: Calendar diagnostics use info styling instead of success styling for unverified visibility.
- Confirmed web asset query strings are `v2.3.2-r5`.
- Confirmed Service Worker cache name is `mp-logmanager-gas-v2-3-2-r5`.
- Added `RELEASE_NOTES_v2.3.2-r5.md`.
- Confirmed the `v2.3.2-r5` GitHub Release was created manually.

### r5 Constraints
- No JSON schema or top-level data structure changes.
- No GAS API contract changes.
- No Calendar sync semantic changes.
- No stable Calendar event matching, event ID persistence, upsert behavior, deduplication, JSON splitting, differential save, or archive migration.
- Save still does not automatically sync Calendar events.

### r5 Verification
- `node --check web/js/app.js`

## Post-release OpenSpec Maintenance
After the `v2.3.2-r5` tag and GitHub Release, completed OpenSpec changes were archived as repository maintenance. This happened after the release tag, so these archive commits are not part of the `v2.3.2-r5` tagged release contents.

### OpenSpec Maintenance Completed
- Archived completed OpenSpec changes and created live specs for `data-performance`, `google-sync`, `journal`, `journal-layout`, and `mobile-task-ux`.
- Removed undeployed task-template behavior from current specs; `add-task-templates` remains archived documentation only until the Web App implements templates.
- Aligned the large-data warning spec with implemented save-time byte-threshold warnings.
- Added deployed multi-entry Journal behavior to the current Journal spec.
- Reconciled and archived `add-google-sync` after aligning it with the deployed manual-sync behavior.
- Updated the live Google sync spec to cover settings, manual Calendar/Google Tasks sync requests, GAS setup/template endpoints, and the fact that task save does not auto-sync.

### OpenSpec Maintenance Verification
- `openspec validate --specs --strict --no-interactive`
- Current spec validation passes with 5 live specs.
- `openspec validate add-google-sync --strict --no-interactive`
- `openspec list` now reports no active changes.

## Developer Setup Documentation
Added `docs/DEV_SETUP.md` to document per-PC setup for Git, Node.js LTS, GitHub CLI, OpenSpec CLI, validation commands, local-only `.codex-tools/`, and Windows/PowerShell UTF-8 precautions.

### Developer Setup Verification
- Confirmed `.codex-tools/` remains ignored in `.gitignore`.
- Checked merged cleanup branches were removed locally and from `origin`.

## Google Sync Spec Follow-up
Updated the live Google sync spec to preserve the deployed per-task Calendar opt-out behavior: tasks with `sync_calendar === false` remain excluded from manual Calendar sync even when the global Calendar sync setting is ON.

### Google Sync Spec Verification
- `openspec validate --specs --strict --no-interactive`

## Google Sync Documentation Follow-up
Clarified in `README.md`, `docs/GOOGLE_SYNC_SETUP.md`, and `docs/USER_MANUAL.md` that Google Calendar / Google Tasks sync is manual: task save persists data to GAS / Google Drive but does not auto-sync to Google services.

## v2.3.2 Release Completed
v2.3.2 was completed, validated, tagged, and released. This release stayed intentionally low risk: diagnostics and UX only, with no JSON schema changes, no top-level data structure changes, no GAS API contract changes, and no Calendar sync semantic changes.

### Completed Work
- Adopted `openspec/changes/improve-save-load-mobile-task-sync/` as the official v2.3.2 OpenSpec proposal.
- Rewrote the OpenSpec proposal, design, tasks, and spec deltas in readable English UTF-8.
- Added diagnostic-only `DataAPI.lastMetrics` for save/load type, item count, approximate JSON size, timing, status, and timestamp.
- Added Tasks/Journal save start, confirmed success, failure, and large JSON warning feedback.
- Changed unconfirmed GAS save responses (`cors_blocked`, `requested (fallback)`) to warning feedback instead of confirmed success.
- Enlarged the iPhone Tasks details textarea and verified it is usable.
- Clarified that GAS connection test only verifies GAS ping, not Calendar sync.
- Added manual Calendar sync diagnostics for sent/skipped/completed task counts.
- Prevented duplicate manual sync requests while a sync is already running.
- Updated web asset query strings and Service Worker cache name through `v2.3.2-r4`.
- Added `RELEASE_NOTES_v2.3.2.md`.
- Created and pushed the `v2.3.2` tag.
- GitHub Release `v2.3.2` was created manually on GitHub.

### Verification
- `node --check web/js/api.js`
- `node --check web/js/app.js`
- `node --check web/js/tasks.js`
- `node --check web/js/journal.js`
- `openspec validate improve-save-load-mobile-task-sync --strict --no-interactive`
- Manual browser checks:
  - Tasks save OK.
  - Journal save OK.
  - iPhone Tasks detail field OK.
  - GAS ping and Calendar sync messaging are distinct.
  - Manual Calendar sync OK.
  - Repeated sync-button taps produce only one Calendar event.

### Notes
- Save still does not automatically sync Calendar events. Manual sync remains required by design in v2.3.2.
- Stable Calendar event matching, event ID persistence, upsert behavior, deduplication, JSON splitting, differential save, and archive migration remain future work.
- `.codex-tools/` was created locally for portable `node`, `npm`, `gh`, and OpenSpec CLI usage, but is not committed.

## Recent History
- 2026-06-03: v2.3.1 improved Tasks density, desktop width usage, README screenshots, and PWA cache versioning.
- 2026-06-02: v2.3.0 improved Journal density and responsive layout.
- 2026-04-02: v2.2.5 completed Google sync setup reliability and GAS authorization guidance.
- 2026-03-30: v2.0.0 moved persistence to Google Drive + GAS.
