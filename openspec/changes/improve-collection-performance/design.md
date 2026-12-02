## Initial implementation

The browser waits for the active view to finish loading and schedules the other read after rendering. Opening the second tab or refreshing explicitly may start that read sooner. Requests for the same collection share one in-flight load. The active view shows its own load status so background requests do not cover the screen. Refresh is deferred to the next user attempt when an existing collection write is in progress, preventing its response from replacing data with a pre-save snapshot.

GAS still validates every committed part. Its exact JSON text is compared with each new partition. The new manifest keeps the original generation and part number on reused references, including when their position in the collection changes. A reference without these fields derives its filename from the manifest generation and its position, which permits reads of existing manifests. Backend versions sharing these Drive roots must understand the additional fields before this code starts writing mixed-generation manifests. On uncertain manifest publication, leave both the previous and staged files available. A later retry reads the current manifest and skips writes if the proposed snapshot is already committed.

## Follow-up design for record-level saving

1. Introduce a capability-negotiated mutation endpoint. Send one operation with a unique operation ID, the target record ID, its expected revision, and the replacement record or deletion intent. For creates, assign the record ID on the server and return it. Preserve existing record IDs. Before enabling mutations, establish unambiguous IDs for legacy records or leave that collection on full-array saves pending explicit migration.
2. Keep a record-ID-to-part and revision index with the committed manifest. Under the script lock, check the current revision before editing. A matching revision permits an edit even if another record in the same part changed. A stale revision returns a conflict and the current record or deletion state so the client can keep and reconcile its draft. Read and replace only the affected part, plus any part needed for a size split. Publish the new part references, index and operation receipt atomically through the root. Keep old parts until publication completes.
3. Check an operation receipt before the revision comparison. A retry of an already committed operation returns the original result and record ID, including after a lost response. Reject reuse of an operation ID with a different request. Store receipts with the commit, and pair any bounded receipt retention with a server-enforced retry window. Once a request expires, require a fresh read and user reconciliation before submitting any new operation.
4. Negotiate support by collection and enforce snapshot revisions on any full-array writer sharing a mutation-enabled collection. A client lacking a revision can still read but must update before it can replace that collection. All writers sharing a root must use the same deployment lock and revision checks.
5. Verify two clients changing the same record, two clients changing different records in one part, create and delete after a lost response, mutation retries with altered payloads, and interruptions on each side of manifest publication. Confirm that an ordinary edit reads only the root and affected part and uploads only the edited record plus metadata.

## Follow-up decision for reading

Measure cold starts and repeat starts on a disposable GAS deployment using the same endpoint settings and data volumes. If the first Journal read is the main delay, prefer range reads while keeping all-period search complete through a server search or explicit all-period fetch. If repeat starts on one device are the main delay, prefer an endpoint-scoped IndexedDB snapshot with background revalidation and keep writes gated on a fresh read. Startup deferral alone does not reduce bytes when both reads finish.

## Local benchmark

Chrome on Windows loaded the actual Web App against the Apps Script source running with an in-memory Drive mock. Each collection had three synthetic records with either 250,000 or 1,100,000 padding bytes per record. Each simulated request had 70 ms fixed delay plus 25 ms per file content read and 45 ms per file mutation, serialized to model the script lock. To compare lock orders, one run added 55 ms to delivery of the Tasks GET. Measurements came from navigation to the first visible Tasks list and the save button click to the confirmed success notice. The 1280 px rows are medians of three independent runs. The 390 px rows are single runs.

| Viewport | First in lock before the change | Storage | First list before → after (ms) | Confirmed Tasks save before → after (ms) |
| --- | --- | --- | ---: | ---: |
| 1280 px | Journal | Single file | 723 → 570 | 302 → 270 |
| 1280 px | Journal | Three parts | 995 → 812 | 1010 → 807 |
| 1280 px | Tasks | Single file | 486 → 482 | 270 → 269 |
| 1280 px | Tasks | Three parts | 744 → 699 | 1127 → 791 |
| 390 px | Journal | Single file | 607 → 549 | 320 → 288 |
| 390 px | Journal | Three parts | 929 → 840 | 927 → 837 |

`DataAPI.lastMetrics` recorded the same JSON sizes before and after. Save sizes include the POST envelope.

| Storage | Tasks GET bytes | Journal GET bytes | Tasks POST bytes | Drive content reads / part creates / root writes / part trashes |
| --- | ---: | ---: | ---: | --- |
| Single file | 750,419 | 750,443 | 750,488 | 1 / 0 / 1 / 0 → 1 / 0 / 1 / 0 |
| Three parts | 3,300,419 | 3,300,443 | 3,300,488 | 4 / 3 / 1 / 3 → 4 / 1 / 1 / 1 |

Chromium search found a marker from a past date in the final Journal part after startup. A separate slow-Journal run at 390 px confirmed the loading indicator and a single Journal GET when opening that tab during preloading. The timing results describe this delay model. Actual Apps Script and Drive timings and the choice between range reads and IndexedDB caching still require an isolated GAS benchmark. For that benchmark, repeat both storage sizes on the same endpoint, collect `DataAPI.lastMetrics` for each operation, and compare cold and repeat runs with the same test records and browser settings.
