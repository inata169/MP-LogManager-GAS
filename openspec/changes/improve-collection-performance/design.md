## Initial implementation

The browser waits for the active view to finish loading and schedules the other read after rendering. Opening the second tab or refreshing explicitly may start that read sooner. Requests for the same collection share one in-flight load. The active view shows its own load status so background requests do not cover the screen. Refresh is deferred to the next user attempt when an existing collection write is in progress, preventing its response from replacing data with a pre-save snapshot.

GAS still validates every committed part. Its exact JSON text is compared with each new partition. The new manifest keeps the original generation and part number on reused references, including when their position in the collection changes. A reference without these fields derives its filename from the manifest generation and its position, which permits reads of existing manifests. Backend versions sharing these Drive roots must understand the additional fields before this code starts writing mixed-generation manifests. On uncertain manifest publication, leave both the previous and staged files available. A later retry reads the current manifest and skips writes if the proposed snapshot is already committed.

## Versioned record saves

The `records` read format returns record revisions. An older deployment returns its original array. The updated client uses the record endpoint for compatible collections. The first versioned write migrates an existing array or v1 manifest with unique IDs and keeps a complete pre-migration backup. Collections with ambiguous legacy IDs continue to use the existing full-array flow. Once migrated, the old full-array write is rejected. Deployments using the same Drive root need to use the same script project and be upgraded before migration.

The browser assigns a stable new ID for each editor. Edits carry the selected record's revision. GAS checks the revision under the script lock and publishes the changed part and its new revision in one manifest update. A hash of the complete mutation, including the expected revision, acts as the receipt while it remains the latest revision for that ID. The same request can be confirmed after a lost response. After a later operation on that record, it instead returns a conflict. Tombstones preserve the last deletion receipt and prevent reuse of deleted IDs. They grow with the number of deletions. Old files remain available if the outcome of publication is uncertain.

## Lists, details and reopening

The indexed manifest contains lightweight list fields. Journal selects the active date and fetches an opened entry separately. Tasks reads details when expanded, fetched for an edit, or needed for manual Google sync. An explicit text search can load the complete collection once and retain it in the active view for subsequent filtering. IndexedDB keys include the deployment, collection and view type. The browser checks the manifest version before it enables writing. Missing or cleared caches use an ordinary fetch. On legacy storage GAS may still need to read all parts to honor a selected date until the first compatible mutation migrates the collection.

## Deferred cleanup and deployment

Each indexed commit records retired parts in the manifest without trashing them during the save. The owner can schedule `cleanupRetiredCollectionParts` to check names and the current manifest and move at most ten eligible parts per collection to the Trash after seven days. The pre-migration full backup remains separate. If the scheduled cleanup is omitted, the retired files remain in Drive.

The later record-storage implementation was verified using synthetic data. A steady-state one-record edit read the manifest and one part, created one replacement, published the manifest, and made zero trash calls on the request. A date list and a matching cached revision each required one Drive content read. The full detail fetch read the manifest and the selected part. In a fixture with 3.3 MB of archived Journal data, editing a single short entry reduced the JSON POST body from 3,300,303 bytes to 231 bytes. The one-entry date list was 290 bytes and the matching-snapshot response was 107 bytes. These are JSON body sizes from the mock, including the API envelope, and do not include HTTP overhead or the subsequent detail request.

Chromium verified separate desktop and mobile-width editors, stale-draft rejection, date and detail loading, older Journal search, a lost Journal response, recovery of a Task creation after a lost response and reload, and IndexedDB revalidation. A separate browser run verified saves against the older full-array API. Live Apps Script and Drive timing remain pending.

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
